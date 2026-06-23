const express = require("express");
const crypto = require("crypto");
const path = require("path");
const { supabase } = require("./db");

const app = express();
const port = process.env.PORT || 3000;
const host = process.env.HOST || "127.0.0.1";

const defaultSettings = {
  voteMode: "single_per_book",
  updatedAt: null,
  updatedBy: "system"
};

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ---- 数据访问层（Supabase） ----

// 把 supabase 查询结果的 error 转成带状态码的异常
function throwOnError(error, message) {
  if (error) {
    const err = new Error(message);
    err.statusCode = 500;
    err.cause = error;
    console.error(message, error);
    throw err;
  }
}

// 数据库行（下划线）→ 业务对象（驼峰），保持与前端约定的字段名一致
function mapUser(row) {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    salt: row.salt,
    createdAt: row.created_at,
    isAdmin: Boolean(row.is_admin)
  };
}

async function readBooks() {
  const { data, error } = await supabase
    .from("books")
    .select("id, title, author, description, cover")
    .order("id", { ascending: true });
  throwOnError(error, "读取图书数据失败");
  return data || [];
}

// 把 votes 表的行聚合成 { bookId: { count, records:[{username, votedAt}] } }
async function readVotes() {
  const { data, error } = await supabase
    .from("votes")
    .select("book_id, username, voted_at")
    .order("voted_at", { ascending: true });
  throwOnError(error, "读取投票数据失败");

  const votes = {};
  for (const row of data || []) {
    if (!votes[row.book_id]) {
      votes[row.book_id] = { count: 0, records: [] };
    }
    votes[row.book_id].count += 1;
    votes[row.book_id].records.push({
      username: row.username,
      votedAt: row.voted_at
    });
  }
  return votes;
}

async function readUsers() {
  const { data, error } = await supabase.from("users").select("*");
  throwOnError(error, "读取用户数据失败");
  return (data || []).map(mapUser);
}

async function readSettings() {
  const { data, error } = await supabase
    .from("settings")
    .select("vote_mode, updated_at, updated_by")
    .eq("id", 1)
    .maybeSingle();
  throwOnError(error, "读取系统设置失败");

  if (!data) {
    return { ...defaultSettings };
  }

  return {
    voteMode: data.vote_mode,
    updatedAt: data.updated_at,
    updatedBy: data.updated_by
  };
}

// ---- 纯逻辑辅助函数 ----

function normalizeVoteEntry(entry) {
  if (!entry || Array.isArray(entry) || typeof entry !== "object") {
    return { count: 0, records: [] };
  }

  return {
    count: Number.isFinite(entry.count) ? entry.count : 0,
    records: Array.isArray(entry.records) ? entry.records : []
  };
}

function getVoteEntry(votes, bookId) {
  return normalizeVoteEntry(votes[bookId]);
}

function normalizeCredential(value) {
  return typeof value === "string" ? value.trim() : "";
}

function createPasswordHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function createUserId() {
  return `user-${crypto.randomUUID()}`;
}

function createPublicUser(user) {
  return {
    id: user.id,
    username: user.username,
    isAdmin: Boolean(user.isAdmin)
  };
}

function createAdminUserView(user) {
  return {
    id: user.id,
    username: user.username,
    createdAt: user.createdAt,
    isAdmin: Boolean(user.isAdmin)
  };
}

async function requireAdmin(username) {
  const adminUsername = normalizeCredential(username);

  if (!adminUsername) {
    const error = new Error("没有系统管理权限");
    error.statusCode = 403;
    throw error;
  }

  const users = await readUsers();
  const user = users.find((item) => item.username === adminUsername);

  if (!user?.isAdmin) {
    const error = new Error("没有系统管理权限");
    error.statusCode = 403;
    throw error;
  }

  return user;
}

function isValidVoteMode(voteMode) {
  return voteMode === "single_total" || voteMode === "single_per_book";
}

function hasUserVotedAnyBook(votes, username) {
  return Object.values(votes).some((entry) =>
    normalizeVoteEntry(entry).records.some((record) => record.username === username)
  );
}

function hasUserVotedBook(votes, bookId, username) {
  return getVoteEntry(votes, bookId).records.some((record) => record.username === username);
}

function assertCanVote(settings, votes, bookId, username) {
  if (!isValidVoteMode(settings.voteMode)) {
    const error = new Error("系统投票规则配置错误");
    error.statusCode = 500;
    throw error;
  }

  if (settings.voteMode === "single_total" && hasUserVotedAnyBook(votes, username)) {
    const error = new Error("当前投票规则不允许重复投票");
    error.statusCode = 409;
    throw error;
  }

  if (settings.voteMode === "single_per_book" && hasUserVotedBook(votes, bookId, username)) {
    const error = new Error("当前投票规则不允许重复投票");
    error.statusCode = 409;
    throw error;
  }
}

function buildChartData(books, votes) {
  const totalVotes = books.reduce((total, book) => total + getVoteEntry(votes, book.id).count, 0);

  return {
    totalVotes,
    items: books.map((book) => {
      const count = getVoteEntry(votes, book.id).count;

      return {
        bookId: book.id,
        title: book.title,
        votes: count,
        percent: totalVotes > 0 ? Number(((count / totalVotes) * 100).toFixed(2)) : 0
      };
    })
  };
}

function buildBookResponse(books, votes) {
  return books.map((book) => ({
    ...book,
    votes: getVoteEntry(votes, book.id).count,
    voteRecords: getVoteEntry(votes, book.id).records
  }));
}

function sendError(response, statusCode, message) {
  response.status(statusCode).json({
    success: false,
    message
  });
}

// ---- 路由 ----

app.get("/api/books", async (request, response) => {
  try {
    const books = await readBooks();
    const votes = await readVotes();

    response.json({
      success: true,
      data: {
        books: buildBookResponse(books, votes),
        chart: buildChartData(books, votes)
      }
    });
  } catch (error) {
    console.error("Failed to read books:", error);
    sendError(response, 500, "读取图书数据失败");
  }
});

app.post("/api/votes", async (request, response) => {
  try {
    const { bookId } = request.body || {};
    const username = normalizeCredential(request.body?.username);

    if (typeof bookId !== "string" || bookId.trim() === "" || !username) {
      sendError(response, 400, "请求参数错误");
      return;
    }

    const users = await readUsers();
    const userExists = users.some((user) => user.username === username);

    if (!userExists) {
      sendError(response, 401, "请先登录后再投票");
      return;
    }

    const books = await readBooks();
    const bookExists = books.some((book) => book.id === bookId);

    if (!bookExists) {
      sendError(response, 404, "图书不存在");
      return;
    }

    const votes = await readVotes();
    const settings = await readSettings();
    assertCanVote(settings, votes, bookId, username);

    const record = {
      username,
      votedAt: new Date().toISOString()
    };

    const { error } = await supabase.from("votes").insert({
      book_id: bookId,
      username,
      voted_at: record.votedAt
    });
    throwOnError(error, "保存投票数据失败");

    // 同步更新内存中的 votes，用于返回最新图表
    const currentEntry = getVoteEntry(votes, bookId);
    votes[bookId] = {
      count: currentEntry.count + 1,
      records: [...currentEntry.records, record]
    };

    response.json({
      success: true,
      data: {
        bookId,
        votes: votes[bookId].count,
        record,
        chart: buildChartData(books, votes)
      }
    });
  } catch (error) {
    console.error("Failed to save vote:", error);
    sendError(response, error.statusCode || 500, error.statusCode ? error.message : "保存投票数据失败");
  }
});

app.post("/api/register", async (request, response) => {
  try {
    const username = normalizeCredential(request.body?.username);
    const password = normalizeCredential(request.body?.password);

    if (!username || !password) {
      sendError(response, 400, "用户名和密码不能为空");
      return;
    }

    const users = await readUsers();
    const usernameExists = users.some((user) => user.username === username);

    if (usernameExists) {
      sendError(response, 409, "用户名已存在");
      return;
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const user = {
      id: createUserId(),
      username,
      passwordHash: createPasswordHash(password, salt),
      salt,
      createdAt: new Date().toISOString(),
      isAdmin: false
    };

    const { error } = await supabase.from("users").insert({
      id: user.id,
      username: user.username,
      password_hash: user.passwordHash,
      salt: user.salt,
      created_at: user.createdAt,
      is_admin: user.isAdmin
    });
    throwOnError(error, "保存用户数据失败");

    response.status(201).json({
      success: true,
      data: createPublicUser(user)
    });
  } catch (error) {
    console.error("Failed to register user:", error);
    sendError(response, error.statusCode || 500, "保存用户数据失败");
  }
});

app.post("/api/login", async (request, response) => {
  try {
    const username = normalizeCredential(request.body?.username);
    const password = normalizeCredential(request.body?.password);

    if (!username || !password) {
      sendError(response, 400, "用户名和密码不能为空");
      return;
    }

    const users = await readUsers();
    const user = users.find((item) => item.username === username);

    if (!user) {
      sendError(response, 401, "用户名或密码错误");
      return;
    }

    const passwordHash = createPasswordHash(password, user.salt);

    if (passwordHash !== user.passwordHash) {
      sendError(response, 401, "用户名或密码错误");
      return;
    }

    response.json({
      success: true,
      data: createPublicUser(user)
    });
  } catch (error) {
    console.error("Failed to login user:", error);
    sendError(response, error.statusCode || 500, "读取用户数据失败");
  }
});

app.get("/api/admin/users", async (request, response) => {
  try {
    await requireAdmin(request.query.username);
    const users = await readUsers();

    response.json({
      success: true,
      data: users.map(createAdminUserView)
    });
  } catch (error) {
    console.error("Failed to read admin users:", error);
    sendError(response, error.statusCode || 500, error.message || "读取用户数据失败");
  }
});

app.get("/api/admin/books", async (request, response) => {
  try {
    await requireAdmin(request.query.username);
    const books = await readBooks();

    response.json({
      success: true,
      data: books
    });
  } catch (error) {
    console.error("Failed to read admin books:", error);
    sendError(response, error.statusCode || 500, error.message || "读取图书数据失败");
  }
});

app.put("/api/admin/books/:bookId", async (request, response) => {
  try {
    const { bookId } = request.params;
    const { title, author, description, cover } = request.body || {};

    await requireAdmin(request.body?.username);

    if (
      typeof title !== "string" ||
      title.trim() === "" ||
      typeof author !== "string" ||
      author.trim() === "" ||
      typeof description !== "string" ||
      typeof cover !== "string"
    ) {
      sendError(response, 400, "图书参数错误");
      return;
    }

    const { data, error } = await supabase
      .from("books")
      .update({
        title: title.trim(),
        author: author.trim(),
        description: description.trim(),
        cover: cover.trim()
      })
      .eq("id", bookId)
      .select("id, title, author, description, cover")
      .maybeSingle();
    throwOnError(error, "保存图书数据失败");

    if (!data) {
      sendError(response, 404, "图书不存在");
      return;
    }

    response.json({
      success: true,
      data
    });
  } catch (error) {
    console.error("Failed to update admin book:", error);
    sendError(response, error.statusCode || 500, error.message || "保存图书数据失败");
  }
});

app.get("/api/admin/settings", async (request, response) => {
  try {
    await requireAdmin(request.query.username);
    const settings = await readSettings();

    response.json({
      success: true,
      data: settings
    });
  } catch (error) {
    console.error("Failed to read admin settings:", error);
    sendError(response, error.statusCode || 500, error.message || "读取系统设置失败");
  }
});

app.put("/api/admin/settings", async (request, response) => {
  try {
    const username = normalizeCredential(request.body?.username);
    const voteMode = normalizeCredential(request.body?.voteMode);

    await requireAdmin(username);

    if (!isValidVoteMode(voteMode)) {
      sendError(response, 400, "投票规则参数错误");
      return;
    }

    const settings = {
      voteMode,
      updatedAt: new Date().toISOString(),
      updatedBy: username
    };

    const { error } = await supabase.from("settings").upsert({
      id: 1,
      vote_mode: settings.voteMode,
      updated_at: settings.updatedAt,
      updated_by: settings.updatedBy
    });
    throwOnError(error, "保存系统设置失败");

    response.json({
      success: true,
      data: settings
    });
  } catch (error) {
    console.error("Failed to update admin settings:", error);
    sendError(response, error.statusCode || 500, error.message || "保存系统设置失败");
  }
});

app.use((request, response) => {
  sendError(response, 404, "资源不存在");
});

app.listen(port, host, () => {
  console.log(`Book voting app is running at http://${host}:${port}`);
});

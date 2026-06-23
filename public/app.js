const bookGrid = document.querySelector("#bookGrid");
const statusBox = document.querySelector("#status");
const openLoginButton = document.querySelector("#openLoginButton");
const openRegisterButton = document.querySelector("#openRegisterButton");
const signedInPanel = document.querySelector("#signedInPanel");
const currentUsername = document.querySelector("#currentUsername");
const logoutButton = document.querySelector("#logoutButton");
const adminToggleButton = document.querySelector("#adminToggleButton");
const adminPanel = document.querySelector("#adminPanel");
const adminRefreshButton = document.querySelector("#adminRefreshButton");
const adminUserList = document.querySelector("#adminUserList");
const adminBookList = document.querySelector("#adminBookList");
const adminSettingsForm = document.querySelector("#adminSettingsForm");
const authModal = document.querySelector("#authModal");
const authForm = document.querySelector("#authForm");
const modalTitle = document.querySelector("#modalTitle");
const modalHint = document.querySelector("#modalHint");
const usernameInput = document.querySelector("#usernameInput");
const passwordInput = document.querySelector("#passwordInput");
const authSubmitButton = document.querySelector("#authSubmitButton");
const switchAuthModeButton = document.querySelector("#switchAuthModeButton");
const closeModalButton = document.querySelector("#closeModalButton");
const chartCard = document.querySelector("#chartCard");
const chartLegend = document.querySelector("#chartLegend");
const chartEmpty = document.querySelector("#chartEmpty");

const currentUserKey = "voteBookCurrentUser";
const chartColors = ["#007aff", "#34c759", "#ff9500", "#af52de", "#ff2d55"];

let authMode = "login";
let latestBooks = [];
let latestChart = {
  totalVotes: 0,
  items: []
};
let adminLoaded = false;

function setStatus(message, type = "") {
  statusBox.textContent = message;
  statusBox.className = type ? `status ${type}` : "status";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const result = await response.json().catch(() => null);

  if (!response.ok || !result?.success) {
    throw new Error(result?.message || "请求失败");
  }

  return result.data;
}

function getCurrentUser() {
  const value = localStorage.getItem(currentUserKey);

  if (!value) {
    return null;
  }

  try {
    return JSON.parse(value);
  } catch (error) {
    localStorage.removeItem(currentUserKey);
    return null;
  }
}

function saveCurrentUser(user) {
  localStorage.setItem(
    currentUserKey,
    JSON.stringify({
      id: user.id,
      username: user.username,
      isAdmin: Boolean(user.isAdmin)
    })
  );
}

function clearCurrentUser() {
  localStorage.removeItem(currentUserKey);
}

function renderAuthState() {
  const user = getCurrentUser();

  if (user?.username) {
    openLoginButton.hidden = true;
    openRegisterButton.hidden = true;
    signedInPanel.hidden = false;
    currentUsername.textContent = user.username;
    adminToggleButton.hidden = !user.isAdmin;

    if (!user.isAdmin) {
      hideAdminPanel();
    }

    return;
  }

  openLoginButton.hidden = false;
  openRegisterButton.hidden = false;
  signedInPanel.hidden = true;
  currentUsername.textContent = "";
  adminToggleButton.hidden = true;
  hideAdminPanel();
}

function setAuthMode(mode) {
  authMode = mode;
  const isLogin = authMode === "login";

  modalTitle.textContent = isLogin ? "登录账号" : "注册账号";
  modalHint.textContent = isLogin ? "登录后即可为喜欢的图书投票。" : "创建账号后再登录即可参与投票。";
  authSubmitButton.textContent = isLogin ? "登录" : "注册";
  switchAuthModeButton.textContent = isLogin ? "还没有账号？去注册" : "已有账号？去登录";
  passwordInput.autocomplete = isLogin ? "current-password" : "new-password";
}

function openAuthModal(mode = "login", message = "") {
  setAuthMode(mode);
  authModal.hidden = false;
  document.body.classList.add("modal-open");

  if (message) {
    setStatus(message, "error");
  }

  requestAnimationFrame(() => {
    usernameInput.focus();
  });
}

function closeAuthModal() {
  authModal.hidden = true;
  document.body.classList.remove("modal-open");
  authForm.reset();
}

function getCredentials() {
  return {
    username: usernameInput.value.trim(),
    password: passwordInput.value.trim()
  };
}

function setAuthSubmitDisabled(disabled) {
  authSubmitButton.disabled = disabled;
  switchAuthModeButton.disabled = disabled;
  closeModalButton.disabled = disabled;
}

async function submitAuth() {
  const credentials = getCredentials();

  if (!credentials.username || !credentials.password) {
    setStatus("用户名和密码不能为空", "error");
    return;
  }

  const endpoint = authMode === "register" ? "/api/register" : "/api/login";
  const originalText = authSubmitButton.textContent;

  try {
    setAuthSubmitDisabled(true);
    authSubmitButton.textContent = authMode === "register" ? "注册中" : "登录中";
    setStatus(authMode === "register" ? "正在注册用户..." : "正在登录...");

    const user = await fetchJson(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(credentials)
    });

    if (authMode === "login") {
      saveCurrentUser(user);
      adminLoaded = false;
      renderAuthState();
      closeAuthModal();
      setStatus(`登录成功，当前用户：${user.username}`, "success");
      return;
    }

    authForm.reset();
    setAuthMode("login");
    setStatus("注册成功，请继续登录。", "success");
  } catch (error) {
    console.error(error);
    setStatus(error.message || "操作失败，请稍后重试。", "error");
  } finally {
    setAuthSubmitDisabled(false);
    setAuthMode(authMode);
  }
}

function createBookCard(book) {
  const article = document.createElement("article");
  article.className = "book-card";
  article.dataset.bookId = book.id;

  article.innerHTML = `
    <div>
      <div class="book-cover" aria-hidden="true">📘</div>
      <h2 class="book-title">${escapeHtml(book.title)}</h2>
      <p class="book-author">${escapeHtml(book.author)}</p>
      <p class="book-description">${escapeHtml(book.description || "暂无简介。")}</p>
    </div>
    <div class="book-footer">
      <span class="vote-count">
        <strong data-vote-count>${Number(book.votes) || 0}</strong>
        当前票数
      </span>
      <button class="vote-button" type="button" data-vote-button>投票</button>
    </div>
  `;

  const button = article.querySelector("[data-vote-button]");
  button.addEventListener("click", () => voteForBook(book.id, article));

  return article;
}

function renderBooks(books) {
  bookGrid.innerHTML = "";

  if (!Array.isArray(books) || books.length === 0) {
    bookGrid.innerHTML = '<div class="empty-state">暂无图书数据。</div>';
    return;
  }

  const fragment = document.createDocumentFragment();
  books.forEach((book) => {
    fragment.appendChild(createBookCard(book));
  });
  bookGrid.appendChild(fragment);
}

function buildChartGradient(items) {
  let start = 0;

  return items
    .map((item, index) => {
      const end = start + item.percent;
      const color = chartColors[index % chartColors.length];
      const segment = `${color} ${start}% ${end}%`;
      start = end;
      return segment;
    })
    .join(", ");
}

function renderChart(chart) {
  latestChart = chart || {
    totalVotes: 0,
    items: []
  };

  chartLegend.innerHTML = "";

  if (!latestChart.totalVotes) {
    chartCard.style.background = "linear-gradient(145deg, #eef3f8, #ffffff)";
    chartEmpty.hidden = false;
    return;
  }

  chartCard.style.background = `conic-gradient(${buildChartGradient(latestChart.items)})`;
  chartEmpty.hidden = true;

  const fragment = document.createDocumentFragment();
  latestChart.items.forEach((item, index) => {
    const row = document.createElement("li");
    row.className = "chart-legend-item";
    row.innerHTML = `
      <span class="legend-color" style="background: ${chartColors[index % chartColors.length]}"></span>
      <span class="legend-title">${escapeHtml(item.title)}</span>
      <strong>${item.votes} 票</strong>
      <span>${item.percent}%</span>
    `;
    fragment.appendChild(row);
  });
  chartLegend.appendChild(fragment);
}

async function loadBooks() {
  try {
    setStatus("正在加载图书...");
    const data = await fetchJson("/api/books");
    latestBooks = Array.isArray(data) ? data : data.books;
    renderBooks(latestBooks);
    renderChart(Array.isArray(data) ? buildLocalChart(latestBooks) : data.chart);
    setStatus("图书已加载，可以开始投票。", "success");
  } catch (error) {
    console.error(error);
    bookGrid.innerHTML = '<div class="empty-state">图书加载失败，请稍后重试。</div>';
    renderChart({ totalVotes: 0, items: [] });
    setStatus(error.message || "读取图书数据失败", "error");
  }
}

function buildLocalChart(books) {
  const totalVotes = books.reduce((total, book) => total + (Number(book.votes) || 0), 0);

  return {
    totalVotes,
    items: books.map((book) => ({
      bookId: book.id,
      title: book.title,
      votes: Number(book.votes) || 0,
      percent: totalVotes > 0 ? Number((((Number(book.votes) || 0) / totalVotes) * 100).toFixed(2)) : 0
    }))
  };
}

function updateBookVote(bookId, votes) {
  latestBooks = latestBooks.map((book) => (book.id === bookId ? { ...book, votes } : book));
  const card = bookGrid.querySelector(`[data-book-id="${bookId}"]`);
  const voteCount = card?.querySelector("[data-vote-count]");

  if (voteCount) {
    voteCount.textContent = votes;
  }
}

function getAdminUser() {
  const user = getCurrentUser();

  if (!user?.username || !user.isAdmin) {
    return null;
  }

  return user;
}

function getAdminQuery() {
  const user = getAdminUser();
  return `username=${encodeURIComponent(user.username)}`;
}

function hideAdminPanel() {
  adminPanel.hidden = true;
}

function renderAdminUsers(users) {
  if (!Array.isArray(users) || users.length === 0) {
    adminUserList.innerHTML = '<tr><td colspan="4">暂无用户数据。</td></tr>';
    return;
  }

  adminUserList.innerHTML = users
    .map(
      (user) => `
        <tr>
          <td>${escapeHtml(user.id || "-")}</td>
          <td>${escapeHtml(user.username || "-")}</td>
          <td>${user.isAdmin ? "管理员" : "普通用户"}</td>
          <td>${escapeHtml(formatDate(user.createdAt))}</td>
        </tr>
      `
    )
    .join("");
}

function renderAdminBooks(books) {
  if (!Array.isArray(books) || books.length === 0) {
    adminBookList.innerHTML = '<div class="empty-state">暂无图书数据。</div>';
    return;
  }

  adminBookList.innerHTML = books.map(createAdminBookForm).join("");
}

function createAdminBookForm(book) {
  return `
    <form class="book-admin-form" data-admin-book-id="${escapeHtml(book.id)}">
      <div class="book-admin-meta">
        <span class="book-admin-id">${escapeHtml(book.id)}</span>
        <strong>${escapeHtml(book.title || "未命名图书")}</strong>
      </div>
      <label>
        <span>图书名称</span>
        <input name="title" type="text" value="${escapeHtml(book.title || "")}" />
      </label>
      <label>
        <span>作者</span>
        <input name="author" type="text" value="${escapeHtml(book.author || "")}" />
      </label>
      <label>
        <span>简介</span>
        <textarea name="description" rows="3">${escapeHtml(book.description || "")}</textarea>
      </label>
      <label>
        <span>封面地址</span>
        <input name="cover" type="text" value="${escapeHtml(book.cover || "")}" />
      </label>
      <button class="vote-button" type="submit">保存图书</button>
    </form>
  `;
}

function renderAdminSettings(settings) {
  const voteMode = settings?.voteMode || "single_per_book";
  const input = adminSettingsForm.querySelector(`input[name="voteMode"][value="${voteMode}"]`);

  if (input) {
    input.checked = true;
  }
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("zh-CN", {
    hour12: false
  });
}

function setAdminControlsDisabled(disabled) {
  adminRefreshButton.disabled = disabled;
  adminSettingsForm.querySelectorAll("input, button").forEach((element) => {
    element.disabled = disabled;
  });
  adminBookList.querySelectorAll("input, textarea, button").forEach((element) => {
    element.disabled = disabled;
  });
}

async function loadAdminData() {
  const user = getAdminUser();

  if (!user) {
    setStatus("没有系统管理权限。", "error");
    hideAdminPanel();
    return;
  }

  try {
    setAdminControlsDisabled(true);
    setStatus("正在加载系统管理数据...");

    const query = getAdminQuery();
    const [users, books, settings] = await Promise.all([
      fetchJson(`/api/admin/users?${query}`),
      fetchJson(`/api/admin/books?${query}`),
      fetchJson(`/api/admin/settings?${query}`)
    ]);

    renderAdminUsers(users);
    renderAdminBooks(books);
    renderAdminSettings(settings);
    adminLoaded = true;
    setStatus("系统管理数据已加载。", "success");
  } catch (error) {
    console.error(error);
    setStatus(error.message || "加载系统管理数据失败", "error");
  } finally {
    setAdminControlsDisabled(false);
  }
}

async function toggleAdminPanel() {
  const user = getAdminUser();

  if (!user) {
    setStatus("没有系统管理权限。", "error");
    hideAdminPanel();
    return;
  }

  adminPanel.hidden = !adminPanel.hidden;

  if (!adminPanel.hidden && !adminLoaded) {
    await loadAdminData();
  }

  if (!adminPanel.hidden) {
    adminPanel.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });
  }
}

async function updateAdminBook(form) {
  const user = getAdminUser();
  const bookId = form.dataset.adminBookId;

  if (!user || !bookId) {
    setStatus("没有系统管理权限。", "error");
    return;
  }

  const formData = new FormData(form);
  const payload = {
    username: user.username,
    title: String(formData.get("title") || "").trim(),
    author: String(formData.get("author") || "").trim(),
    description: String(formData.get("description") || "").trim(),
    cover: String(formData.get("cover") || "").trim()
  };

  if (!payload.title || !payload.author) {
    setStatus("图书名称和作者不能为空。", "error");
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  const originalText = submitButton.textContent;

  try {
    submitButton.disabled = true;
    submitButton.textContent = "保存中";
    setStatus("正在保存图书信息...");

    await fetchJson(`/api/admin/books/${encodeURIComponent(bookId)}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    await loadBooks();
    await loadAdminData();
    setStatus("图书信息已保存。", "success");
  } catch (error) {
    console.error(error);
    setStatus(error.message || "保存图书信息失败", "error");
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = originalText;
  }
}

async function updateAdminSettings() {
  const user = getAdminUser();
  const voteMode = new FormData(adminSettingsForm).get("voteMode");

  if (!user) {
    setStatus("没有系统管理权限。", "error");
    return;
  }

  if (!voteMode) {
    setStatus("请选择投票规则。", "error");
    return;
  }

  try {
    setAdminControlsDisabled(true);
    setStatus("正在保存投票规则...");

    await fetchJson("/api/admin/settings", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        username: user.username,
        voteMode
      })
    });

    setStatus("投票规则已保存。", "success");
  } catch (error) {
    console.error(error);
    setStatus(error.message || "保存投票规则失败", "error");
  } finally {
    setAdminControlsDisabled(false);
  }
}

async function voteForBook(bookId, card) {
  const user = getCurrentUser();

  if (!user?.username) {
    openAuthModal("login", "请先登录后再投票");
    return;
  }

  const button = card.querySelector("[data-vote-button]");
  const originalText = button.textContent;

  try {
    button.disabled = true;
    button.textContent = "投票中";
    setStatus("正在提交投票...");

    const data = await fetchJson("/api/votes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        bookId,
        username: user.username
      })
    });

    updateBookVote(bookId, data.votes);
    renderChart(data.chart || buildLocalChart(latestBooks));
    setStatus(`投票成功，已记录用户：${user.username}`, "success");
  } catch (error) {
    console.error(error);
    setStatus(error.message || "投票失败，请稍后重试。", "error");

    if (error.message === "请先登录后再投票") {
      clearCurrentUser();
      renderAuthState();
      openAuthModal("login");
    }
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

authForm.addEventListener("submit", (event) => {
  event.preventDefault();
  submitAuth();
});

openLoginButton.addEventListener("click", () => {
  openAuthModal("login");
});

openRegisterButton.addEventListener("click", () => {
  openAuthModal("register");
});

switchAuthModeButton.addEventListener("click", () => {
  setAuthMode(authMode === "login" ? "register" : "login");
});

closeModalButton.addEventListener("click", closeAuthModal);

authModal.addEventListener("click", (event) => {
  if (event.target === authModal) {
    closeAuthModal();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !authModal.hidden) {
    closeAuthModal();
  }
});

logoutButton.addEventListener("click", () => {
  const user = getCurrentUser();
  clearCurrentUser();
  adminLoaded = false;
  renderAuthState();
  setStatus(user?.username ? `${user.username} 已退出登录。` : "已退出登录。", "success");
});

adminToggleButton.addEventListener("click", () => {
  toggleAdminPanel();
});

adminRefreshButton.addEventListener("click", () => {
  loadAdminData();
});

adminSettingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  updateAdminSettings();
});

adminBookList.addEventListener("submit", (event) => {
  event.preventDefault();
  updateAdminBook(event.target);
});

renderAuthState();
loadBooks();

// 一次性数据迁移脚本：把 data/*.json 导入 Supabase
// 用法：node migrate.js
require("dotenv").config();

const fs = require("fs/promises");
const path = require("path");
const { supabase } = require("./db");

const dataDir = path.join(__dirname, "data");

async function readJson(name) {
  const content = await fs.readFile(path.join(dataDir, name), "utf8");
  return JSON.parse(content);
}

async function migrate() {
  // 1. 图书
  const books = await readJson("book.json");
  const bookRows = books.map((b) => ({
    id: b.id,
    title: b.title,
    author: b.author,
    description: b.description || "",
    cover: b.cover || ""
  }));
  let res = await supabase.from("books").upsert(bookRows);
  if (res.error) throw new Error("books: " + res.error.message);
  console.log(`✅ books 导入 ${bookRows.length} 条`);

  // 2. 用户（JS 驼峰 → 数据库下划线）
  const users = await readJson("user.json");
  const userRows = users.map((u) => ({
    id: u.id,
    username: u.username,
    password_hash: u.passwordHash,
    salt: u.salt,
    created_at: u.createdAt,
    is_admin: Boolean(u.isAdmin)
  }));
  res = await supabase.from("users").upsert(userRows);
  if (res.error) throw new Error("users: " + res.error.message);
  console.log(`✅ users 导入 ${userRows.length} 条`);

  // 3. 投票：只迁真实 records（每条记录 = 一行），忽略虚高的 count
  const votes = await readJson("vote.json");
  const voteRows = [];
  for (const [bookId, entry] of Object.entries(votes)) {
    const records = Array.isArray(entry?.records) ? entry.records : [];
    for (const record of records) {
      voteRows.push({
        book_id: bookId,
        username: record.username,
        voted_at: record.votedAt
      });
    }
  }
  if (voteRows.length > 0) {
    res = await supabase.from("votes").insert(voteRows);
    if (res.error) throw new Error("votes: " + res.error.message);
  }
  console.log(`✅ votes 导入 ${voteRows.length} 条（仅真实记录）`);

  // 4. 投票规则（固定 id=1）
  const settings = await readJson("settings.json");
  res = await supabase.from("settings").upsert({
    id: 1,
    vote_mode: settings.voteMode,
    updated_at: settings.updatedAt,
    updated_by: settings.updatedBy
  });
  if (res.error) throw new Error("settings: " + res.error.message);
  console.log("✅ settings 导入完成");

  console.log("\n🎉 迁移全部完成！");
}

migrate().catch((error) => {
  console.error("❌ 迁移失败:", error.message);
  process.exit(1);
});

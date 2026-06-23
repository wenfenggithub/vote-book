require("dotenv").config();

const { createClient } = require("@supabase/supabase-js");

// Node.js < 22 没有内置 WebSocket，用 ws 包补上（supabase-js 初始化时需要）
if (!globalThis.WebSocket) {
  globalThis.WebSocket = require("ws");
}

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    "缺少 SUPABASE_URL 或 SUPABASE_SERVICE_KEY，请检查项目根目录的 .env 文件"
  );
}

// 后端使用 Secret key，拥有完整读写权限（会绕过 RLS）
const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

module.exports = { supabase };

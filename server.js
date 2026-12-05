const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");

const ADMIN_USER = "admin";
const ADMIN_PASSWORD = "1234"; // Local demo only. Replace before public deployment.
const BUSINESS_DAYS = [1, 2, 3, 4, 5]; // Monday-Friday (0=Sunday)
const OPEN_TIME = "09:00";
const CLOSE_TIME = "18:00";
const SLOT_MINUTES = 30;

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) {
  fs.writeFileSync(DB_FILE, JSON.stringify({ customers: [], bookings: [], schedules: [] }, null, 2));
}

function readDb() {
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}
function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}


function cleanupOldBookingData() {
  const db = readDb();

  // Tính ngày cách hiện tại 1 tháng theo lịch.
  const now = new Date();
  const day = now.getDate();

  const cutoff = new Date(now);
  cutoff.setDate(1);
  cutoff.setMonth(cutoff.getMonth() - 1);

  const lastDayOfPreviousMonth = new Date(
    cutoff.getFullYear(),
    cutoff.getMonth() + 1,
    0
  ).getDate();

  cutoff.setDate(Math.min(day, lastDayOfPreviousMonth));

  const cutoffDate = [
    cutoff.getFullYear(),
    String(cutoff.getMonth() + 1).padStart(2, "0"),
    String(cutoff.getDate()).padStart(2, "0")
  ].join("-");

  // Tìm các booking có ngày đặt lịch cũ hơn 1 tháng.
  const oldBookings = db.bookings.filter(
    booking => booking.date < cutoffDate
  );

  const oldBookingIds = new Set(
    oldBookings.map(booking => booking.bookingId)
  );

  // Xóa booking cũ.
  db.bookings = db.bookings.filter(
    booking => booking.date >= cutoffDate
  );

  // Xóa schedule cũ và schedule liên quan đến booking đã xóa.
  db.schedules = db.schedules.filter(schedule => {
    if (schedule.date < cutoffDate) {
      return false;
    }

    if (
      schedule.source === "USER" &&
      oldBookingIds.has(schedule.bookingId)
    ) {
      return false;
    }

    return true;
  });

  // Chỉ giữ customer còn liên kết với booking.
  const remainingCustomerIds = new Set(
    db.bookings.map(booking => booking.customerId)
  );

  db.customers = db.customers.filter(
    customer => remainingCustomerIds.has(customer.customerId)
  );

  // Lưu dữ liệu sau khi xóa.
  writeDb(db);

  if (oldBookings.length > 0) {
    console.log(
      `[AUTO CLEANUP] Đã xóa ${oldBookings.length} booking cũ.`
    );
  }
}

// Xóa dữ liệu cũ khi server khởi động.
cleanupOldBookingData();

// Tự động kiểm tra và xóa dữ liệu mỗi 24 giờ.
setInterval(() => {
  try {
    cleanupOldBookingData();
  } catch (error) {
    console.error("[AUTO CLEANUP ERROR]", error);
  }
}, 24 * 60 * 60 * 1000);

function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => raw += chunk);
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { reject(e); }
    });
  });
}
function parseCookies(req) {
  const result = {};
  (req.headers.cookie || "").split(";").forEach(part => {
    const index = part.indexOf("=");
    if (index > -1) result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  });
  return result;
}
const sessions = new Set();
function isAdmin(req) {
  const token = parseCookies(req).admin_session;
  return !!token && sessions.has(token);
}
function requireAdmin(req, res) {
  if (!isAdmin(req)) {
    json(res, 401, { message: "管理者ログインが必要です。" });
    return false;
  }
  return true;
}
function dateIsBusinessDay(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  return BUSINESS_DAYS.includes(d.getDay());
}
function timeToMinutes(value) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}
function getTimes() {
  const result = [];
  for (let t = timeToMinutes(OPEN_TIME); t + SLOT_MINUTES <= timeToMinutes(CLOSE_TIME); t += SLOT_MINUTES) {
    result.push(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
  }
  return result;
}
function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function validJapanesePhone(value) {
  const normalized = String(value || "").replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[^\d+]/g, "");
  if (normalized.startsWith("+81")) {
    const digits = normalized.slice(3).replace(/\D/g, "");
    return digits.length === 9 || digits.length === 10;
  }
  const digits = normalized.replace(/\D/g, "");
  return digits.length === 10 || digits.length === 11;
}
function findSchedule(db, date, time) {
  return db.schedules.find(s => s.date === date && s.time === time);
}
function makeId() {
  return crypto.randomBytes(8).toString("hex");
}

function getBookingRange() {
  const now = new Date();
  const maxDate = new Date(now);
  maxDate.setMonth(maxDate.getMonth() + 3);

  return { now, maxDate };
}

function isWithinBookingRange(date, time) {
  if (!date || !time) return false;

  const { now, maxDate } = getBookingRange();
  const slotDate = new Date(`${date}T${time}:00`);

  return !Number.isNaN(slotDate.getTime()) &&
    slotDate >= now &&
    slotDate <= maxDate;
}

function getWeekStart(date) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getMaxWeekStart() {
  const { maxDate } = getBookingRange();
  return getWeekStart(
    `${maxDate.getFullYear()}-${String(maxDate.getMonth() + 1).padStart(2, "0")}-${String(maxDate.getDate()).padStart(2, "0")}`
  );
}

async function handleApi(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/config") {
    const range = getBookingRange();

    return json(res, 200, {
      businessDays: BUSINESS_DAYS,
      openTime: OPEN_TIME,
      closeTime: CLOSE_TIME,
      slotMinutes: SLOT_MINUTES,
      currentWeekStart: getWeekStart(
        `${range.now.getFullYear()}-${String(range.now.getMonth() + 1).padStart(2, "0")}-${String(range.now.getDate()).padStart(2, "0")}`
      ),
      maxWeekStart: getMaxWeekStart()
    });
  }

  if (req.method === "GET" && url.pathname === "/api/week") {
    const start = url.searchParams.get("start");

    if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      return json(res, 400, { message: "日付が正しくありません。" });
    }

    const currentWeekStart = getWeekStart(
      `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(new Date().getDate()).padStart(2, "0")}`
    );

    const maxWeekStart = getMaxWeekStart();

    if (start < currentWeekStart || start > maxWeekStart) {
      return json(res, 400, { message: "閲覧可能な期間外です。" });
    }

    const db = readDb();
    const days = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(start + "T12:00:00");
      d.setDate(d.getDate() + i);

      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

      days.push({
        date,
        businessDay: dateIsBusinessDay(date),

        slots: getTimes().map(time => {
          const row = findSchedule(db, date, time);
          const withinRange = isWithinBookingRange(date, time);

          return {
            time,
            available: !row && withinRange && dateIsBusinessDay(date),
            source: row ? row.source : null,
            withinRange,
            past: new Date(`${date}T${time}:00`) < new Date()
          };
        })
      });
    }

    return json(res, 200, {
      days,
      times: getTimes(),
      currentWeekStart,
      maxWeekStart
    });
  }

  if (req.method === "POST" && url.pathname === "/api/book") {
    let body;
    try { body = await readBody(req); } catch { return json(res, 400, { message: "入力データを読み取れません。" }); }
    const { fullName, email, phone, company, date, time } = body;
    const errors = {};
    if (!String(fullName || "").trim()) errors.fullName = "氏名は必須です。";
    // if (!validEmail(String(email || "").trim())) errors.email = "メールアドレスの形式が正しくありません。";
    // if (!validJapanesePhone(phone)) errors.phone = "日本の電話番号が正しくありません。";
    if (!String(company || "").trim()) errors.company = "会社名は必須です。";
    if (!date || !time) errors.datetime = "日時を選択してください。";
    if (date && (
      !dateIsBusinessDay(date) ||
      !getTimes().includes(time) ||
      !isWithinBookingRange(date, time)
    )) {
      errors.datetime = "選択された日時が無効であるか、予約受付期間を過ぎています。";
    }
    if (Object.keys(errors).length) return json(res, 400, { message: "入力内容を確認してください。", errors });

    const db = readDb();
    if (findSchedule(db, date, time)) return json(res, 409, { message: "この枠は他のお客様によって予約されたか、管理者によってロックされました。別の日時を選択してください。" });

    const customerId = makeId();
    const bookingId = makeId();
    const customer = {
      // customerId, fullName: String(fullName).trim(), email: String(email).trim(),
      // phone: String(phone).trim(), company: String(company).trim(),
      // createdAt: new Date().toISOString()
      customerId, fullName: String(fullName).trim(), company: String(company).trim(),
      createdAt: new Date().toISOString()
    };
    const booking = { bookingId, customerId, date, time, status: "ACTIVE", createdAt: new Date().toISOString() };
    db.customers.push(customer);
    db.bookings.push(booking);
    db.schedules.push({ scheduleId: makeId(), date, time, source: "USER", bookingId, createdAt: new Date().toISOString() });
    writeDb(db);
    return json(res, 201, { message: "予約が完了しました！", booking: { date, time, fullName: customer.fullName } });
  }

  if (req.method === "POST" && url.pathname === "/api/admin/login") {
    let body;
    try { body = await readBody(req); } catch { return json(res, 400, { message: "入力データが正しくありません。" }); }
    if (body.username !== ADMIN_USER || body.password !== ADMIN_PASSWORD) {
      return json(res, 401, { message: "ユーザー名またはパスワードが正しくありません。" });
    }
    const token = crypto.randomBytes(24).toString("hex");
    sessions.add(token);
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Set-Cookie": `admin_session=${token}; HttpOnly; SameSite=Strict; Path=/`,
      "Cache-Control": "no-store"
    });
    return res.end(JSON.stringify({ message: "ログインしました。" }));
  }

  if (req.method === "POST" && url.pathname === "/api/admin/logout") {
    const token = parseCookies(req).admin_session;
    if (token) sessions.delete(token);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": "admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" });
    return res.end(JSON.stringify({ message: "ログアウトしました。" }));
  }

  if (req.method === "GET" && url.pathname === "/api/admin/me") {
    return json(res, 200, { loggedIn: isAdmin(req) });
  }

  if (req.method === "POST" && url.pathname === "/api/admin/toggle-slot") {
    if (!requireAdmin(req, res)) return;
    let body;
    try { body = await readBody(req); } catch { return json(res, 400, { message: "入力データが正しくありません。" }); }
    const { date, time, action } = body;
    if (
      !date ||
      !getTimes().includes(time) ||
      !dateIsBusinessDay(date) ||
      !isWithinBookingRange(date, time) ||
      !["block", "unblock"].includes(action)
    ) {
      return json(res, 400, {
        message: "日時が無効であるか、過去の日時、または指定可能期間外です。"
      });
    }
    const db = readDb();
    const existing = findSchedule(db, date, time);
    if (action === "block") {
      if (existing) return json(res, 409, { message: "この枠はすでに X（予約不可）になっています。" });
      db.schedules.push({ scheduleId: makeId(), date, time, source: "ADMIN", bookingId: null, createdAt: new Date().toISOString() });
    } else {
      if (!existing) return json(res, 409, { message: "この枠はすでに O（予約可能）になっています。" });
      if (existing.source === "USER" && existing.bookingId) {
        const booking = db.bookings.find(b => b.bookingId === existing.bookingId);
        if (booking) booking.status = "CANCELLED";
      }
      db.schedules = db.schedules.filter(s => s.scheduleId !== existing.scheduleId);
    }
    writeDb(db);
    return json(res, 200, { message: action === "block" ? "枠をロックしました。" : "枠のロックを解除しました。予約が入っていた場合は CANCELLED に更新されます。" });
  }

  if (req.method === "GET" && url.pathname === "/api/admin/bookings") {
    if (!requireAdmin(req, res)) return;
    const db = readDb();
    const result = db.bookings.map(b => {
      const customer = db.customers.find(c => c.customerId === b.customerId) || {};
      return { ...b, fullName: customer.fullName, email: customer.email, phone: customer.phone, company: customer.company };
    }).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    return json(res, 200, { bookings: result });
  }

  // Lấy danh sách các slot do Admin khóa
  if (req.method === "GET" && url.pathname === "/api/admin/schedules") {
    if (!requireAdmin(req, res)) return;

    const db = readDb();

    const schedules = db.schedules
      .filter(s => s.source === "ADMIN")
      .sort((a, b) => {
        return (a.date + a.time).localeCompare(b.date + a.time);
      });

    return json(res, 200, { schedules });
  }

  // Xóa một slot do Admin khóa
  if (req.method === "POST" && url.pathname === "/api/admin/schedules/delete") {
    if (!requireAdmin(req, res)) return;

    let body;

    try {
      body = await readBody(req);
    } catch {
      return json(res, 400, {
        message: "入力データが正しくありません。"
      });
    }

    const { scheduleId } = body;

    if (!scheduleId) {
      return json(res, 400, {
        message: "スケジュールIDが正しくありません。"
      });
    }

    const db = readDb();

    const schedule = db.schedules.find(
      s => s.scheduleId === scheduleId && s.source === "ADMIN"
    );

    if (!schedule) {
      return json(res, 404, {
        message: "ロックされた管理者スケジュールが見つかりません。"
      });
    }

    db.schedules = db.schedules.filter(
      s => s.scheduleId !== scheduleId
    );

    writeDb(db);

    return json(res, 200, {
      message: "管理者ロックを削除しました。枠が再び開放されました。"
    });
  }

  if (req.method === "POST" && url.pathname === "/api/admin/bookings/delete") {
    if (!requireAdmin(req, res)) return;

    let body;

    try {
      body = await readBody(req);
    } catch {
      return json(res, 400, { message: "入力データが正しくありません。" });
    }

    const { bookingId } = body;

    if (!bookingId) {
      return json(res, 400, { message: "予約IDが正しくありません。" });
    }

    const db = readDb();

    const booking = db.bookings.find(
      b => b.bookingId === bookingId
    );

    if (!booking) {
      return json(res, 404, { message: "予約が見つかりません。" });
    }

    // Xóa booking.
    db.bookings = db.bookings.filter(
      b => b.bookingId !== bookingId
    );

    // Xóa schedule tương ứng.
    db.schedules = db.schedules.filter(
      s => s.bookingId !== bookingId
    );

    // Chỉ xóa customer nếu không còn booking nào liên quan.
    const customerStillUsed = db.bookings.some(
      b => b.customerId === booking.customerId
    );

    if (!customerStillUsed) {
      db.customers = db.customers.filter(
        c => c.customerId !== booking.customerId
      );
    }

    writeDb(db);

    return json(res, 200, {
      message: "予約を削除しました。"
    });
  }

  return json(res, 404, { message: "API not found." });
}

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname.startsWith("/api/")) {
    try { await handleApi(req, res, url); }
    catch (error) { console.error(error); json(res, 500, { message: "ローカルサーバーエラーが発生しました。" }); }
    return;
  }

  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";
  if (pathname === "/admin") pathname = "/admin.html";
  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) return json(res, 403, { message: "Forbidden" });
  fs.readFile(filePath, (error, data) => {
    if (error) return json(res, 404, { message: "ページが見つかりません。" });
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Booking site is running: http://localhost:${PORT}`);
  console.log(`Admin page: http://localhost:${PORT}/admin`);
});
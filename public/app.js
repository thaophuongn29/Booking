const $ = id => document.getElementById(id);
const state = {
  weekStart: null,
  selected: null,
  days: [],
  times: [],
  currentWeekStart: null,
  maxWeekStart: null
};

function showSuccessPopup(message, title = "Thành công!") {
  const oldPopup = document.querySelector(".success-popup-overlay");

  if (oldPopup) {
    oldPopup.remove();
  }

  const overlay = document.createElement("div");
  overlay.className = "success-popup-overlay";

  overlay.innerHTML = `
    <div class="success-popup" role="dialog" aria-modal="true">
      <div class="success-popup-icon">✓</div>
      <h3>${title}</h3>
      <p></p>
      <button type="button">Đóng</button>
    </div>
  `;

  overlay.querySelector("p").textContent = message;

  document.body.appendChild(overlay);

  const closeButton = overlay.querySelector("button");

  closeButton.addEventListener("click", () => {
    overlay.remove();
  });

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      overlay.remove();
    }
  });
}

function localDateString(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
function formatDate(dateStr, options = { weekday: "short", day: "2-digit", month: "2-digit" }) {
  return new Date(dateStr + "T12:00:00").toLocaleDateString("vi-VN", options);
}
function showError(id, message) { $(id + "Error").textContent = message || ""; }
async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || "Có lỗi xảy ra."), { data, status: response.status });
  return data;
}
function clearErrors() {
  ["fullName", "email", "phone", "company", "datetime"].forEach(id => showError(id, ""));
}
function validateForm() {
  clearErrors();
  let valid = true;
  if (!$("fullName").value.trim()) { showError("fullName", "Vui lòng nhập họ tên."); valid = false; }
  const email = $("email").value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError("email", "Email không đúng định dạng."); valid = false; }
  const phone = $("phone").value.trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[^\d+]/g, "");
  const phoneDigits = phone.startsWith("+81") ? phone.slice(3).replace(/\D/g, "") : phone.replace(/\D/g, "");
  if (!(phone.startsWith("+81") ? [9, 10].includes(phoneDigits.length) : [10, 11].includes(phoneDigits.length))) {
    showError("phone", "Nhập số điện thoại Nhật hợp lệ, ví dụ 090-1234-5678."); valid = false;
  }
  if (!$("company").value.trim()) { showError("company", "Vui lòng nhập tên công ty."); valid = false; }
  if (!state.selected) { showError("datetime", "Vui lòng chọn ngày giờ."); valid = false; }
  return valid;
}
async function loadWeek() {
  const config = await api("/api/config");

  state.currentWeekStart = config.currentWeekStart;
  state.maxWeekStart = config.maxWeekStart;

  const data = await api(
    `/api/week?start=${localDateString(state.weekStart)}`
  );

  state.days = data.days;
  state.times = data.times;

  renderCalendar();
  updateWeekNavigation();
}

function updateWeekNavigation() {
  $("prevWeek").disabled =
    localDateString(state.weekStart) <= state.currentWeekStart;

  $("nextWeek").disabled =
    localDateString(state.weekStart) >= state.maxWeekStart;
}
function renderCalendar() {
  const grid = $("calendarGrid");
  grid.innerHTML = "";
  const first = state.days[0]?.date;
  const last = state.days[6]?.date;
  $("weekLabel").textContent = `${formatDate(first, { day: "2-digit", month: "2-digit", year: "numeric" })} – ${formatDate(last, { day: "2-digit", month: "2-digit", year: "numeric" })}`;
  const blank = document.createElement("div");
  blank.className = "calendar-cell calendar-head";
  blank.textContent = "Giờ";
  grid.appendChild(blank);
  state.days.forEach(day => {
    const head = document.createElement("div");
    head.className = "calendar-cell calendar-head" + (day.businessDay ? "" : " disabled-day");
    head.innerHTML = `${formatDate(day.date, { weekday: "short" })}<small>${formatDate(day.date, { day: "2-digit", month: "2-digit" })}</small>`;
    grid.appendChild(head);
  });
  state.times.forEach(time => {
    const timeCell = document.createElement("div");
    timeCell.className = "calendar-cell time-cell";
    timeCell.textContent = time;
    grid.appendChild(timeCell);
    state.days.forEach(day => {
      const cell = document.createElement("div");
      cell.className = "calendar-cell" + (!day.businessDay ? " disabled-day" : "");
      const slot = day.slots.find(s => s.time === time);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "slot-button " + (slot?.available && day.businessDay ? "available" : "unavailable");
      button.textContent = slot?.available && day.businessDay ? "O" : "X";
      button.disabled = !(
        slot?.available &&
        slot?.withinRange &&
        day.businessDay
      );
      if (state.selected?.date === day.date && state.selected?.time === time) button.classList.add("selected");
      button.addEventListener("click", () => {
        state.selected = { date: day.date, time };
        $("chosenSlotLabel").textContent = `${formatDate(day.date, { weekday: "long", day: "2-digit", month: "long", year: "numeric" })} · ${time}`;
        $("confirmSlot").disabled = false;
        renderCalendar();
      });
      cell.appendChild(button);
      grid.appendChild(cell);
    });
  });
}
$("openCalendar").addEventListener("click", async () => {
  $("calendarModal").hidden = false;
  $("formMessage").textContent = "";
  if (!state.weekStart) state.weekStart = mondayOf(new Date());
  try { await loadWeek(); } catch (e) { $("formMessage").textContent = e.message; }
});
$("closeCalendar").addEventListener("click", () => $("calendarModal").hidden = true);
$("calendarModal").addEventListener("click", e => { if (e.target === $("calendarModal")) $("calendarModal").hidden = true; });
$("prevWeek").addEventListener("click", async () => {
  if (localDateString(state.weekStart) <= state.currentWeekStart) {
    return;
  }

  const previous = new Date(state.weekStart);
  previous.setDate(previous.getDate() - 7);

  if (localDateString(previous) < state.currentWeekStart) {
    return;
  }

  state.weekStart = previous;
  await loadWeek();
});

$("nextWeek").addEventListener("click", async () => {
  if (localDateString(state.weekStart) >= state.maxWeekStart) {
    return;
  }

  const next = new Date(state.weekStart);
  next.setDate(next.getDate() + 7);

  if (localDateString(next) > state.maxWeekStart) {
    return;
  }

  state.weekStart = next;
  await loadWeek();
});
$("confirmSlot").addEventListener("click", () => {
  if (!state.selected) return;
  $("selectedDateText").textContent = `${formatDate(state.selected.date, { weekday: "long", day: "2-digit", month: "long", year: "numeric" })} · ${state.selected.time}`;
  $("openCalendar").classList.add("has-value");
  showError("datetime", "");
  $("calendarModal").hidden = true;
});
$("bookingForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("formMessage").className = "form-message";
  $("formMessage").textContent = "";
  if (!validateForm()) return;
  try {
    const result = await api("/api/book", {
      method: "POST",
      body: JSON.stringify({
        fullName: $("fullName").value, email: $("email").value, phone: $("phone").value,
        company: $("company").value, date: state.selected.date, time: state.selected.time
      })
    });
    // $("formMessage").textContent = `${result.message} ${formatDate(result.booking.date, { weekday: "long", day: "2-digit", month: "long", year: "numeric" })} · ${result.booking.time}`;

    showSuccessPopup(
      `Lịch hẹn của bạn đã được xác nhận vào ${formatDate(
        result.booking.date,
        { weekday: "long", day: "2-digit", month: "long", year: "numeric" }
      )} lúc ${result.booking.time}.`,
      "Đặt lịch thành công!"
    );

    $("bookingForm").reset();
    state.selected = null;
    $("selectedDateText").textContent = "Chọn ngày và giờ";
    $("openCalendar").classList.remove("has-value");
    clearErrors();
  } catch (error) {
    $("formMessage").className = "form-message error";
    $("formMessage").textContent = error.message;
    if (error.status === 409) showError("datetime", "Slot vừa thay đổi. Vui lòng chọn lại.");
  }
});

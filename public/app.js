const $ = id => document.getElementById(id);
const state = {
  weekStart: null,
  selected: null,
  days: [],
  times: [],
  currentWeekStart: null,
  maxWeekStart: null,
  autoMovedToNextWeek: false
};

function showSuccessPopup(message, title = "完了しました！") {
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
      <button type="button">閉じる</button>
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
  return new Date(dateStr + "T12:00:00").toLocaleDateString("ja-JP", options);
}
function showError(id, message) { $(id + "Error").textContent = message || ""; }
async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || "エラーが発生しました。"), { data, status: response.status });
  return data;
}
function clearErrors() {
  //["fullName", "email", "phone", "company", "datetime"].forEach(id => showError(id, ""));
  ["fullName", "company", "datetime"].forEach(id => showError(id, ""));

}
function validateForm() {
  clearErrors();
  let valid = true;
  if (!$("fullName").value.trim()) { showError("fullName", "氏名を入力してください。"); valid = false; }
  // const email = $("email").value.trim();
  // if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showError("email", "メールアドレスの形式が正しくありません。"); valid = false; }
  // const phone = $("phone").value.trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/[^\d+]/g, "");
  // const phoneDigits = phone.startsWith("+81") ? phone.slice(3).replace(/\D/g, "") : phone.replace(/\D/g, "");
  // if (!(phone.startsWith("+81") ? [9, 10].includes(phoneDigits.length) : [10, 11].includes(phoneDigits.length))) {
  //   showError("phone", "有効な日本の電話番号を入力してください（例：090-1234-5678）。"); valid = false;
  // }
  if (!$("company").value.trim()) { showError("company", "会社名を入力してください。"); valid = false; }
  if (!state.selected) { showError("datetime", "日時を選択してください。"); valid = false; }
  return valid;
}


async function loadWeek() {
  const config = await api("/api/config");

  state.currentWeekStart = config.currentWeekStart;
  state.maxWeekStart = config.maxWeekStart;

  // Lấy dữ liệu của tuần đang xem
  let data = await api(
    `/api/week?start=${localDateString(state.weekStart)}`
  );

  state.days = data.days;
  state.times = data.times;

  // Kiểm tra tuần đang xem còn slot khách có thể đặt không
  const hasAvailableSlot = () => {
    return state.days.some(day =>
      day.businessDay &&
      day.slots.some(slot =>
        slot.available && slot.withinRange
      )
    );
  };

  // Nếu tuần đang xem không còn slot có thể đặt
  const isWeekUnavailable = !hasAvailableSlot();

  // Hiển thị thông báo ngay tại tuần hết slot
  const message = $("weekAvailabilityMessage");

  if (message) {
    message.hidden = !isWeekUnavailable;
    message.textContent = isWeekUnavailable
      ? "今週の選択可能な時間は終了しました。"
      : "";
  }

  // Chỉ tự động chuyển tuần khi mới mở trang
  // và tuần đang xem là tuần hiện tại.
  if (
    !state.autoMovedToNextWeek &&
    localDateString(state.weekStart) === state.currentWeekStart &&
    isWeekUnavailable
  ) {
    const nextWeek = new Date(state.weekStart);
    nextWeek.setDate(nextWeek.getDate() + 7);

    const nextWeekString = localDateString(nextWeek);

    if (nextWeekString <= state.maxWeekStart) {
      state.autoMovedToNextWeek = true;
      state.weekStart = nextWeek;

      data = await api(
        `/api/week?start=${localDateString(state.weekStart)}`
      );

      state.days = data.days;
      state.times = data.times;

      // Kiểm tra và hiển thị thông báo cho tuần mới
      const nextWeekHasSlot = state.days.some(day =>
        day.businessDay &&
        day.slots.some(slot =>
          slot.available && slot.withinRange
        )
      );

      message.hidden = nextWeekHasSlot;
      message.textContent = nextWeekHasSlot
        ? ""
        : "今週の選択可能な時間は終了しました。";
    }
  }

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
  $("weekLabel").textContent = `${formatDate(first, { year: "numeric", month: "long", day: "numeric" })} ～ ${formatDate(last, { year: "numeric", month: "long", day: "numeric" })}`;
  const blank = document.createElement("div");
  blank.className = "calendar-cell calendar-head time-cell";
  blank.textContent = "時間";
  grid.appendChild(blank);
  state.days.forEach(day => {
    const head = document.createElement("div");
    head.className = "calendar-cell calendar-head" + (day.businessDay ? "" : " disabled-day");
    head.innerHTML = `${formatDate(day.date, { month: "numeric", day: "numeric" })}<small>${formatDate(day.date, { weekday: "short" })}</small>`;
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
        $("chosenSlotLabel").textContent = `${formatDate(day.date, { year: "numeric", month: "long", day: "numeric", weekday: "short" })} ${time}`;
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
  $("selectedDateText").textContent = `${formatDate(state.selected.date, { year: "numeric", month: "long", day: "numeric", weekday: "short" })} ${state.selected.time}`;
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
        //fullName: $("fullName").value, email: $("email").value, phone: $("phone").value,
        fullName: $("fullName").value,
        company: $("company").value, date: state.selected.date, time: state.selected.time
      })
    });
    // $("formMessage").textContent = `${result.message} ${formatDate(result.booking.date, { weekday: "long", day: "2-digit", month: "long", year: "numeric" })} · ${result.booking.time}`;

    showSuccessPopup(
      `${formatDate(
        result.booking.date,
        { year: "numeric", month: "long", day: "numeric", weekday: "short" }
      )} ${result.booking.time} にてご予約が確定しました。`,
      "予約完了！"
    );

    $("bookingForm").reset();
    state.selected = null;
    $("selectedDateText").textContent = "日時を選択";
    $("openCalendar").classList.remove("has-value");
    clearErrors();
  } catch (error) {
    $("formMessage").className = "form-message error";
    $("formMessage").textContent = error.message;
    if (error.status === 409) showError("datetime", "選択された枠の状況が変更されました。再度選択してください。");
  }
});
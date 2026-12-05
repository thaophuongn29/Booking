const $ = id => document.getElementById(id);
const state = {
  weekStart: null,
  days: [],
  times: [],
  currentWeekStart: null,
  maxWeekStart: null,

  allBookings: [],
  bookingPage: 1,
  pageSize: 10,

  allAdminSchedules: [],
  schedulePage: 1,
  autoMovedToNextWeek: false
};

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
async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || "エラーが発生しました。"), { status: response.status });
  return data;
}
function message(text, error = false) {
  $("adminMessage").textContent = text;
  $("adminMessage").className = "form-message" + (error ? " error" : "");
}
async function checkLogin() {
  const result = await api("/api/admin/me");
  $("loginPanel").hidden = result.loggedIn;
  $("adminPanel").hidden = !result.loggedIn;
  if (result.loggedIn) {
    if (!state.weekStart) {
      state.weekStart = mondayOf(new Date());
    }

    await loadWeek();
    await loadBookings();
    await loadAdminSchedules();
  }
}
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("loginMessage").textContent = "";
  try {
    await api("/api/admin/login", { method: "POST", body: JSON.stringify({ username: $("username").value, password: $("password").value }) });
    await checkLogin();
  } catch (error) {
    $("loginMessage").textContent = error.message;
    $("loginMessage").className = "form-message error";
  }
});
$("logoutButton").addEventListener("click", async () => {
  await api("/api/admin/logout", { method: "POST", body: "{}" });
  $("loginPanel").hidden = false;
  $("adminPanel").hidden = true;
});



async function loadWeek() {
  const config = await api("/api/config");

  state.currentWeekStart = config.currentWeekStart;
  state.maxWeekStart = config.maxWeekStart;

  let data = await api(
    `/api/week?start=${localDateString(state.weekStart)}`
  );

  state.days = data.days;
  state.times = data.times;

  // Kiểm tra tuần đang xem còn slot có thể thao tác không
  const hasChangeableSlot = () => {
    return state.days.some(day =>
      day.businessDay &&
      day.slots.some(slot => slot.withinRange)
    );
  };

  const isWeekUnavailable = !hasChangeableSlot();

  const message = $("weekAvailabilityMessage");

  if (message) {
    message.hidden = !isWeekUnavailable;
    message.textContent = isWeekUnavailable
      ? "今週の選択可能な時間は終了しました。"
      : "";
  }

  // Tự động chuyển tuần khi mới mở trang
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

      const nextWeekHasSlot = state.days.some(day =>
        day.businessDay &&
        day.slots.some(slot => slot.withinRange)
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
  $("weekLabel").textContent = `${formatDate(state.days[0].date, { year: "numeric", month: "long", day: "numeric" })} ～ ${formatDate(state.days[6].date, { year: "numeric", month: "long", day: "numeric" })}`;
  const blank = document.createElement("div");
  blank.className = "calendar-cell calendar-head time-cell";
  blank.textContent = "時間";
  grid.appendChild(blank);
  state.days.forEach(day => {
    const head = document.createElement("div");
    head.className = "calendar-cell calendar-head" + (!day.businessDay ? " disabled-day" : "");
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
      const canChange = day.businessDay && slot?.withinRange;

      button.disabled = !canChange;

      button.title = !canChange
        ? "過去の枠または予約可能期間外の枠は変更できません"
        : slot?.available
          ? "クリックして枠をロック"
          : "クリックして枠のロックを解除";

      button.addEventListener("click", () => {
        if (!canChange) return;
        toggleSlot(day.date, time, !!slot?.available);
      });
      cell.appendChild(button);
      grid.appendChild(cell);
    });
  });
}
async function toggleSlot(date, time, currentlyAvailable) {
  const action = currentlyAvailable ? "block" : "unblock";
  const promptText = currentlyAvailable
    ? `${date} ${time} の枠をロックしますか？`
    : `${date} ${time} の枠のロックを解除しますか？\n\nこの枠に予約が入っている場合、予約ステータスは CANCELLED に変更されます。お客様情報は保持されます。`;
  if (!confirm(promptText)) return;
  try {
    const result = await api("/api/admin/toggle-slot", { method: "POST", body: JSON.stringify({ date, time, action }) });
    message(result.message);
    await loadWeek();
    await loadBookings();
    await loadAdminSchedules();
  } catch (error) { message(error.message, true); }
}

// async function loadBookings() {
//   const data = await api("/api/admin/bookings");

//   const now = Date.now();

//   state.allBookings = data.bookings.sort((a, b) => {
//     const dateA = new Date(`${a.date}T${a.time}:00`).getTime();
//     const dateB = new Date(`${b.date}T${b.time}:00`).getTime();

//     return Math.abs(dateA - now) - Math.abs(dateB - now);
//   });

//   state.visibleBookingCount = 20;

//   renderBookings();
// }

// function renderBookings() {
//   const tbody = $("bookingRows");
//   tbody.innerHTML = "";

//   const bookings = state.allBookings.slice(
//     0,
//     state.visibleBookingCount
//   );

//   if (bookings.length === 0) {
//     tbody.innerHTML =
//       '<tr><td colspan="6">Chưa có dữ liệu.</td></tr>';
//   }

//   bookings.forEach(booking => {
//     const tr = document.createElement("tr");

//     const status = document.createElement("td");
//     status.textContent =
//       booking.status === "ACTIVE" ? "Đã đặt" : "Đã hủy";

//     status.className =
//       booking.status === "ACTIVE"
//         ? "status-active"
//         : "status-cancelled";

//     const date = document.createElement("td");
//     date.textContent = `${booking.date} ${booking.time}`;

//     const name = document.createElement("td");
//     name.textContent = booking.fullName || "";

//     const email = document.createElement("td");
//     email.textContent = booking.email || "";

//     const company = document.createElement("td");
//     company.textContent = booking.company || "";

//     const actionCell = document.createElement("td");

//     const deleteButton = document.createElement("button");
//     deleteButton.type = "button";
//     deleteButton.textContent = "Xóa";
//     deleteButton.className = "delete-booking-button";

//     deleteButton.addEventListener("click", () => {
//       deleteBooking(booking);
//     });

//     actionCell.appendChild(deleteButton);

//     tr.append(
//       status,
//       date,
//       name,
//       email,
//       company,
//       actionCell
//     );

//     tbody.appendChild(tr);
//   });

//   $("loadMoreBookings").hidden =
//     state.visibleBookingCount >= state.allBookings.length;
// }

// $("loadMoreBookings").addEventListener("click", () => {
//   state.visibleBookingCount += 20;
//   renderBookings();
// });

// async function deleteBooking(booking) {
//   const confirmed = confirm(
//     `Bạn có chắc muốn xóa lịch đặt này không?\n\n` +
//     `Khách hàng: ${booking.fullName}\n` +
//     `Ngày giờ: ${booking.date} ${booking.time}\n\n` +
//     `Dữ liệu booking, customer và schedule liên quan sẽ bị xóa khỏi db.json.`
//   );

//   if (!confirmed) return;

//   try {
//     const result = await api("/api/admin/bookings/delete", {
//       method: "POST",
//       body: JSON.stringify({
//         bookingId: booking.bookingId
//       })
//     });

//     message(result.message);

//     await loadBookings();
//     await loadWeek();
//     await loadAdminSchedules();

//   } catch (error) {
//     message(error.message, true);
//   }
// }


// ==============================
// ADMIN SET LỊCH
// ==============================

// async function loadAdminSchedules() {
//   const data = await api("/api/admin/schedules");

//   state.allAdminSchedules = data.schedules;
//   state.visibleAdminScheduleCount = 20;

//   renderAdminSchedules();
// }

// function renderAdminSchedules() {
//   const tbody = $("adminScheduleRows");
//   tbody.innerHTML = "";

//   const schedules = state.allAdminSchedules.slice(
//     0,
//     state.visibleAdminScheduleCount
//   );

//   if (schedules.length === 0) {
//     tbody.innerHTML =
//       '<tr><td colspan="4">Chưa có lịch do Admin khóa.</td></tr>';
//   }

//   schedules.forEach(schedule => {
//     const tr = document.createElement("tr");

//     const date = document.createElement("td");
//     date.textContent = schedule.date;

//     const time = document.createElement("td");
//     time.textContent = schedule.time;

//     const source = document.createElement("td");
//     source.textContent = "ADMIN";

//     const actionCell = document.createElement("td");

//     const deleteButton = document.createElement("button");
//     deleteButton.type = "button";
//     deleteButton.textContent = "Xóa";
//     deleteButton.className = "delete-booking-button";

//     deleteButton.addEventListener("click", () => {
//       deleteAdminSchedule(schedule);
//     });

//     actionCell.appendChild(deleteButton);

//     tr.append(date, time, source, actionCell);
//     tbody.appendChild(tr);
//   });

//   $("loadMoreAdminSchedules").hidden =
//     state.visibleAdminScheduleCount >= state.allAdminSchedules.length;
// }

// $("loadMoreAdminSchedules").addEventListener("click", () => {
//   state.visibleAdminScheduleCount += 20;
//   renderAdminSchedules();
// });

// async function deleteAdminSchedule(schedule) {
//   const confirmed = confirm(
//     `Bạn có chắc muốn xóa lịch Admin đã khóa này không?\n\n` +
//     `Ngày: ${schedule.date}\n` +
//     `Giờ: ${schedule.time}\n\n` +
//     `Sau khi xóa, slot này sẽ trở lại trạng thái O và khách có thể đặt lịch.`
//   );

//   if (!confirmed) return;

//   try {
//     const result = await api("/api/admin/schedules/delete", {
//       method: "POST",
//       body: JSON.stringify({
//         scheduleId: schedule.scheduleId
//       })
//     });

//     message(result.message);

//     await loadAdminSchedules();
//     await loadWeek();

//   } catch (error) {
//     message(error.message, true);
//   }
// }


// ==============================
// LỊCH SỬ ĐẶT CHỖ
// ==============================

async function loadBookings() {
  const data = await api("/api/admin/bookings");

  const now = Date.now();

  state.allBookings = data.bookings.sort((a, b) => {
    const dateA = new Date(`${a.date}T${a.time}:00`).getTime();
    const dateB = new Date(`${b.date}T${b.time}:00`).getTime();

    return Math.abs(dateA - now) - Math.abs(dateB - now);
  });

  state.bookingPage = 1;
  renderBookings();
}

function renderBookings() {
  const tbody = $("bookingRows");
  tbody.innerHTML = "";

  const total = state.allBookings.length;
  const pageSize = state.pageSize;
  const totalPages = Math.ceil(total / pageSize);

  if (totalPages > 0 && state.bookingPage > totalPages) {
    state.bookingPage = totalPages;
  }

  const startIndex = (state.bookingPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, total);

  const bookings = state.allBookings.slice(
    startIndex,
    endIndex
  );

  if (bookings.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5">データがありません。</td></tr>';
  }

  bookings.forEach((booking, index) => {
    const tr = document.createElement("tr");

    tr.className = "booking-row";
    tr.tabIndex = 0;
    tr.setAttribute("role", "button");
    tr.title = "クリックして予約詳細を表示";

    // Số thứ tự
    const number = document.createElement("td");
    number.textContent = startIndex + index + 1;

    // Trạng thái
    const status = document.createElement("td");
    status.textContent =
      booking.status === "ACTIVE" ? "予約済み" : "キャンセル済み";

    status.className =
      booking.status === "ACTIVE"
        ? "status-active"
        : "status-cancelled";

    // Ngày giờ
    const date = document.createElement("td");
    date.textContent = `${booking.date} ${booking.time}`;

    // Họ tên
    const name = document.createElement("td");
    name.textContent = booking.fullName || "";

    // Nút xóa
    const actionCell = document.createElement("td");
    const deleteButton = document.createElement("button");

    deleteButton.type = "button";
    deleteButton.className = "delete-booking-button";
    deleteButton.setAttribute("aria-label", "予約を削除");
    deleteButton.title = "予約を削除";

    deleteButton.innerHTML = `
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v7m6-7v7"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
`;
    deleteButton.addEventListener("click", event => {
      event.stopPropagation();
      deleteBooking(booking);
    });

    actionCell.appendChild(deleteButton);

    tr.append(
      number,
      status,
      date,
      name,
      actionCell
    );

    tr.addEventListener("click", () => {
      showBookingDetail(booking);
    });

    tr.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        showBookingDetail(booking);
      }
    });

    tbody.appendChild(tr);
  });

  const from = total === 0 ? 0 : startIndex + 1;
  const to = endIndex;

  $("bookingPageInfo").textContent =
    `${from}～${to}件 / 全${total}件`;

  $("bookingPrevPage").disabled =
    state.bookingPage <= 1;

  $("bookingNextPage").disabled =
    state.bookingPage >= totalPages;
}

$("bookingPrevPage").addEventListener("click", () => {
  if (state.bookingPage <= 1) return;

  state.bookingPage--;
  renderBookings();
});

$("bookingNextPage").addEventListener("click", () => {
  const totalPages = Math.ceil(
    state.allBookings.length / state.pageSize
  );

  if (state.bookingPage >= totalPages) return;

  state.bookingPage++;
  renderBookings();
});

async function deleteBooking(booking) {
  const confirmed = confirm(
    `この予約を削除してもよろしいですか？\n\n` +
    `お客様氏名：${booking.fullName}\n` +
    `予約日時：${booking.date} ${booking.time}\n\n` +
    `関連する予約・お客様・スケジュールデータが削除されます。`
  );

  if (!confirmed) return;

  try {
    const result = await api("/api/admin/bookings/delete", {
      method: "POST",
      body: JSON.stringify({
        bookingId: booking.bookingId
      })
    });

    closeBookingDetail();
    message(result.message);

    await loadBookings();
    await loadWeek();
    await loadAdminSchedules();

  } catch (error) {
    message(error.message, true);
  }
}


// ==============================
// POPUP CHI TIẾT BOOKING
// ==============================

function showBookingDetail(booking) {
  $("detailFullName").textContent =
    booking.fullName || "-";

  // $("detailPhone").textContent =
  //   booking.phone || "-";

  // $("detailEmail").textContent =
  //   booking.email || "-";

  $("detailCompany").textContent =
    booking.company || "-";

  $("detailDateTime").textContent =
    `${booking.date} ${booking.time}`;

  $("detailStatus").textContent =
    booking.status === "ACTIVE" ? "予約済み" : "キャンセル済み";

  $("bookingDetailModal").hidden = false;
}

function closeBookingDetail() {
  $("bookingDetailModal").hidden = true;
}

$("closeBookingDetail").addEventListener("click", closeBookingDetail);

$("bookingDetailModal").addEventListener("click", event => {
  if (event.target === $("bookingDetailModal")) {
    closeBookingDetail();
  }
});

document.addEventListener("keydown", event => {
  if (
    event.key === "Escape" &&
    !$("bookingDetailModal").hidden
  ) {
    closeBookingDetail();
  }
});


// ==============================
// ADMIN SET LỊCH
// ==============================

async function loadAdminSchedules() {
  const data = await api("/api/admin/schedules");

  state.allAdminSchedules = data.schedules;
  state.schedulePage = 1;

  renderAdminSchedules();
}

function renderAdminSchedules() {
  const tbody = $("adminScheduleRows");
  tbody.innerHTML = "";

  const total = state.allAdminSchedules.length;
  const pageSize = state.pageSize;
  const totalPages = Math.ceil(total / pageSize);

  if (totalPages > 0 && state.schedulePage > totalPages) {
    state.schedulePage = totalPages;
  }

  const startIndex = (state.schedulePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, total);

  const schedules = state.allAdminSchedules.slice(
    startIndex,
    endIndex
  );

  if (schedules.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5">管理者がロックしたスケジュールはありません。</td></tr>';
  }

  schedules.forEach((schedule, index) => {
    const tr = document.createElement("tr");

    const number = document.createElement("td");
    number.textContent = startIndex + index + 1;

    const date = document.createElement("td");
    date.textContent = schedule.date;

    const time = document.createElement("td");
    time.textContent = schedule.time;

    const source = document.createElement("td");
    source.textContent = "ADMIN";

    const actionCell = document.createElement("td");

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete-booking-button";
    deleteButton.setAttribute("aria-label", "スケジュールを削除");
    deleteButton.title = "スケジュールを削除";

    deleteButton.innerHTML = `
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v7m6-7v7"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
`;

    deleteButton.addEventListener("click", () => {
      deleteAdminSchedule(schedule);
    });

    actionCell.appendChild(deleteButton);

    tr.append(
      number,
      date,
      time,
      source,
      actionCell
    );

    tbody.appendChild(tr);
  });

  const from = total === 0 ? 0 : startIndex + 1;
  const to = endIndex;

  $("schedulePageInfo").textContent =
    `${from}～${to}件 / 全${total}件`;

  $("schedulePrevPage").disabled =
    state.schedulePage <= 1;

  $("scheduleNextPage").disabled =
    state.schedulePage >= totalPages;
}

$("schedulePrevPage").addEventListener("click", () => {
  if (state.schedulePage <= 1) return;

  state.schedulePage--;
  renderAdminSchedules();
});

$("scheduleNextPage").addEventListener("click", () => {
  const totalPages = Math.ceil(
    state.allAdminSchedules.length / state.pageSize
  );

  if (state.schedulePage >= totalPages) return;

  state.schedulePage++;
  renderAdminSchedules();
});

async function deleteAdminSchedule(schedule) {
  const confirmed = confirm(
    `この管理者ロックを削除してもよろしいですか？\n\n` +
    `日付：${schedule.date}\n` +
    `時間：${schedule.time}\n\n` +
    `削除後、この枠は O（予約可能）に戻り、お客様が予約できるようになります。`
  );

  if (!confirmed) return;

  try {
    const result = await api("/api/admin/schedules/delete", {
      method: "POST",
      body: JSON.stringify({
        scheduleId: schedule.scheduleId
      })
    });

    //message(result.message);

    showSuccessPopup(
      `${schedule.date} ${schedule.time} の枠のロックを解除しました。予約可能になっています。`,
      "管理者スケジュールの削除完了！"
    );

    await loadAdminSchedules();
    await loadWeek();

  } catch (error) {
    message(error.message, true);
  }
}

async function deleteBooking(booking) {
  const confirmed = confirm(
    `この予約を削除してもよろしいですか？\n\n` +
    `お客様氏名：${booking.fullName}\n` +
    `予約日時：${booking.date} ${booking.time}\n\n` +
    `関連する予約・お客様・スケジュールデータがから削除されます。`
  );

  if (!confirmed) return;

  try {
    const result = await api("/api/admin/bookings/delete", {
      method: "POST",
      body: JSON.stringify({
        bookingId: booking.bookingId
      })
    });

    //message(result.message);

    showSuccessPopup(
      `${booking.fullName} 様の予約を削除しました。`,
      "予約の削除完了！"
    );

    await loadBookings();
    await loadWeek();

  } catch (error) {
    message(error.message, true);
  }
}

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

function updateLoadMoreButton() {
  let button = $("loadMoreBookings");

  if (!button) {
    button = document.createElement("button");
    button.id = "loadMoreBookings";
    button.type = "button";
    button.textContent = "もっと見る";
    button.className = "load-more-button";

    $("bookingRows").closest("table").after(button);

    button.addEventListener("click", () => {
      state.visibleBookingCount += 20;
      renderBookings();
    });
  }

  button.hidden =
    state.visibleBookingCount >= state.allBookings.length;
}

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

checkLogin().catch(error => message(error.message, true));
const content = document.querySelector("#page-content");
const modalRoot = document.querySelector("#modal-root");
const toastElement = document.querySelector("#toast");
const pageNames = {
  dashboard: "Overview",
  residents: "Residents",
  rooms: "Rooms",
  allocations: "Allocations",
};
let currentPage = "dashboard";
let cachedResidents = [];
let cachedRooms = [];
let toastTimeout;

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));

const initials = (name) => String(name || "?").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const formatDate = (date) => date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—";
const todayISO = () => new Date().toISOString().slice(0, 10);
const money = (amount) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(amount);

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function showToast(message, isError = false) {
  clearTimeout(toastTimeout);
  toastElement.textContent = message;
  toastElement.classList.toggle("error", isError);
  toastElement.classList.add("visible");
  toastTimeout = setTimeout(() => toastElement.classList.remove("visible"), 3000);
}

function setPage(page) {
  currentPage = pageNames[page] ? page : "dashboard";
  document.querySelectorAll(".nav-link").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === currentPage);
  });
  document.querySelector("#breadcrumb-current").textContent = pageNames[currentPage];
  renderPage().catch((error) => showToast(error.message, true));
}

function heading(eyebrow, title, subtitle, buttonLabel, buttonAction) {
  return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="subtitle">${subtitle}</p></div>
    ${buttonLabel ? `<button class="button button-primary" data-action="${buttonAction}"><span class="plus">+</span>${buttonLabel}</button>` : ""}</div>`;
}

function emptyState(title, message) {
  return `<div class="empty-state"><strong>${title}</strong>${message}</div>`;
}

function residentCell(name) {
  return `<div class="person-cell"><span class="person-initials">${escapeHtml(initials(name))}</span>${escapeHtml(name)}</div>`;
}

function renderResidentRows(residents, includeContact = true) {
  if (!residents.length) return `<tr><td colspan="${includeContact ? 5 : 4}">${emptyState("No residents yet", "Add your first resident to get started.")}</td></tr>`;
  return residents.map((resident) => `<tr>
    <td>${residentCell(resident.full_name)}</td>
    ${includeContact ? `<td>${escapeHtml(resident.phone)}</td><td>${escapeHtml(resident.course || "—")}</td>` : ""}
    <td>${resident.room_number ? `<span class="room-tag">${escapeHtml(resident.room_number)}</span>` : '<span class="status-badge vacant">Not allocated</span>'}</td>
    <td>${formatDate(resident.check_in)}</td>
  </tr>`).join("");
}

function renderRoomRows(rooms) {
  if (!rooms.length) return `<tr><td colspan="5">${emptyState("No rooms added", "Add a room to start managing hostel capacity.")}</td></tr>`;
  return rooms.map((room) => `<tr>
    <td><div class="person-cell"><span class="room-icon">▤</span>${escapeHtml(room.room_number)}</div></td>
    <td>${escapeHtml(room.room_type)}</td><td>${room.occupied} / ${room.capacity} beds</td>
    <td>${money(room.monthly_fee)}</td>
    <td><span class="status-badge ${room.occupied >= room.capacity ? "vacant" : ""}">${room.occupied >= room.capacity ? "Full" : "Available"}</span></td>
  </tr>`).join("");
}

function renderAllocationRows(allocations) {
  if (!allocations.length) return `<tr><td colspan="5">${emptyState("No allocations yet", "Allocate a resident to a room to see it here.")}</td></tr>`;
  return allocations.map((allocation) => `<tr>
    <td>${residentCell(allocation.full_name)}</td>
    <td><span class="room-tag">${escapeHtml(allocation.room_number)}</span></td>
    <td>${formatDate(allocation.check_in)}</td>
    <td>${allocation.check_out
      ? `<span class="status-badge vacant">Checked out</span>`
      : '<span class="status-badge">Active</span>'}</td>
    <td>${allocation.check_out ? '<span class="muted">—</span>' : `<button class="action-button" data-checkout="${allocation.id}">Check out</button>`}</td>
  </tr>`).join("");
}

async function renderPage() {
  if (currentPage === "dashboard") {
    const [overview, residents, rooms] = await Promise.all([
      api("/api/overview"), api("/api/residents"), api("/api/rooms"),
    ]);
    cachedResidents = residents;
    cachedRooms = rooms;
    const allocated = residents.filter((resident) => resident.room_number);
    const recent = [...allocated].sort((a, b) => (b.check_in || "").localeCompare(a.check_in || "")).slice(0, 5);
    const roomPreview = rooms.slice(0, 5);
    content.innerHTML = `${heading("HOSTEL AT A GLANCE", "Good day, Administrator", "Here's what's happening at your hostel today.", "New allocation", "new-allocation")}
      <div class="stats-grid">
        <article class="stat-card"><div class="stat-top"><span>Total residents</span><span class="stat-icon">♙</span></div><div class="stat-number">${overview.residents}</div><div class="stat-note">Registered in the system</div></article>
        <article class="stat-card"><div class="stat-top"><span>Rooms</span><span class="stat-icon">▤</span></div><div class="stat-number">${overview.rooms}</div><div class="stat-note">Across all room types</div></article>
        <article class="stat-card"><div class="stat-top"><span>Beds occupied</span><span class="stat-icon">⌂</span></div><div class="stat-number">${overview.occupied}<span class="muted"> / ${overview.capacity}</span></div><div class="stat-note"><strong>${overview.available} beds available</strong></div></article>
        <article class="stat-card"><div class="stat-top"><span>Occupancy rate</span><span class="stat-icon">◷</span></div><div class="stat-number">${overview.occupancy}<span class="muted">%</span></div><div class="stat-note">Based on total bed capacity</div></article>
      </div>
      <div class="dashboard-grid">
        <section class="panel">
          <div class="panel-heading"><div><h2>Recent residents</h2><div class="panel-subtitle">Latest room allocations</div></div><button class="text-button" data-page="residents">View all →</button></div>
          ${recent.length ? `<div class="table-wrap"><table><thead><tr><th>Resident</th><th>Course</th><th>Room</th><th>Check-in</th></tr></thead><tbody>${recent.map((resident) => `<tr><td>${residentCell(resident.full_name)}</td><td>${escapeHtml(resident.course || "—")}</td><td><span class="room-tag">${escapeHtml(resident.room_number)}</span></td><td>${formatDate(resident.check_in)}</td></tr>`).join("")}</tbody></table></div>` : emptyState("Welcome to HostelHub", "Add residents and rooms to manage your hostel.")}</section>
        <section class="panel occupancy-panel"><h2>Bed occupancy</h2><p>Current utilization across your hostel</p><div class="occupancy-number">${overview.occupied}<span>of ${overview.capacity} beds</span></div><div class="progress-track"><div class="progress-fill" style="width:${overview.occupancy}%"></div></div><div class="occupancy-foot"><span>${overview.occupancy}% occupied</span><span>${overview.available} available</span></div></section>
        <section class="panel"><div class="panel-heading"><div><h2>Room overview</h2><div class="panel-subtitle">Bed availability by room</div></div><button class="text-button" data-page="rooms">View all →</button></div>
          <div class="room-list">${roomPreview.length ? roomPreview.map((room) => `<div class="room-row"><span class="room-icon">▤</span><div class="room-meta"><strong>Room ${escapeHtml(room.room_number)}</strong><small>${escapeHtml(room.room_type)} · ${money(room.monthly_fee)} / month</small></div><span class="room-count">${room.occupied}/${room.capacity}</span></div>`).join("") : emptyState("No rooms yet", "Add your first room.")}</div></section>
      </div>`;
  } else if (currentPage === "residents") {
    const residents = await api("/api/residents");
    cachedResidents = residents;
    content.innerHTML = `${heading("PEOPLE", "Residents", "Manage resident profiles and their current room assignments.", "Add resident", "new-resident")}
      <div class="page-toolbar"><span class="record-count">${residents.length} ${residents.length === 1 ? "resident" : "residents"} registered</span><input class="search-box" type="search" placeholder="Search residents..." aria-label="Search residents"></div>
      <section class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Resident</th><th>Phone</th><th>Course / program</th><th>Room</th><th>Check-in</th></tr></thead><tbody id="filterable-rows">${renderResidentRows(residents)}</tbody></table></div></section>`;
  } else if (currentPage === "rooms") {
    const rooms = await api("/api/rooms");
    cachedRooms = rooms;
    content.innerHTML = `${heading("ACCOMMODATION", "Rooms", "Track room types, rates and available beds.", "Add room", "new-room")}
      <div class="page-toolbar"><span class="record-count">${rooms.length} ${rooms.length === 1 ? "room" : "rooms"} · ${rooms.reduce((sum, room) => sum + room.capacity, 0)} beds total</span><span></span></div>
      <section class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Room</th><th>Type</th><th>Occupancy</th><th>Monthly fee</th><th>Status</th></tr></thead><tbody>${renderRoomRows(rooms)}</tbody></table></div></section>`;
  } else {
    const allocations = await api("/api/allocations");
    content.innerHTML = `${heading("ACCOMMODATION", "Allocations", "Assign residents to rooms and manage check-ins and check-outs.", "New allocation", "new-allocation")}
      <div class="page-toolbar"><span class="record-count">${allocations.filter((item) => !item.check_out).length} active allocations</span><span></span></div>
      <section class="panel table-panel"><div class="table-wrap"><table><thead><tr><th>Resident</th><th>Room</th><th>Check-in</th><th>Status</th><th>Action</th></tr></thead><tbody>${renderAllocationRows(allocations)}</tbody></table></div></section>`;
  }
}

function field(label, name, type = "text", required = true, placeholder = "") {
  return `<div class="form-field"><label for="${name}">${label}${required ? " *" : ""}</label><input class="form-control" id="${name}" name="${name}" type="${type}" ${required ? "required" : ""} ${placeholder ? `placeholder="${placeholder}"` : ""}></div>`;
}

function selectField(label, name, options, placeholder) {
  return `<div class="form-field"><label for="${name}">${label} *</label><select class="form-control" id="${name}" name="${name}" required><option value="">${placeholder}</option>${options.map((option) => `<option value="${option.value}">${escapeHtml(option.label)}</option>`).join("")}</select></div>`;
}

function openModal(title, description, formContent, submitLabel) {
  modalRoot.innerHTML = `<div class="modal-backdrop" data-close-modal><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="modal-header"><div><h2 id="modal-title">${title}</h2><p>${description}</p></div><button class="close-button" aria-label="Close" data-close-modal>×</button></div>
    <form class="modal-form">${formContent}<div class="form-actions"><button type="button" class="button button-secondary" data-close-modal>Cancel</button><button type="submit" class="button button-primary">${submitLabel}</button></div></form></section></div>`;
  modalRoot.querySelector("input, select")?.focus();
}

function showResidentModal() {
  openModal("Add resident", "Enter the resident's contact and study details.", `
    ${field("Full name", "fullName", "text", true, "e.g. Maya Chen")}
    <div class="form-grid">${field("Phone number", "phone", "tel", true, "+1 555 0100")}${field("Email address", "email", "email", false, "name@example.com")}</div>
    ${field("Course / program", "course", "text", false, "e.g. Computer Science")}`, "Save resident");
}

function showRoomModal() {
  openModal("Add room", "Set up a room and its bed capacity.", `
    <div class="form-grid">${field("Room number", "roomNumber", "text", true, "e.g. A-101")}
    ${selectField("Room type", "roomType", ["Single", "Double", "Triple", "Dormitory"].map((item) => ({ value: item, label: item })), "Select type")}</div>
    <div class="form-grid">${field("Bed capacity", "capacity", "number", true, "e.g. 2")}
    ${field("Monthly fee ($)", "monthlyFee", "number", true, "e.g. 450")}</div>`, "Save room");
  modalRoot.querySelector('[name="capacity"]').min = "1";
  modalRoot.querySelector('[name="capacity"]').max = "100";
  modalRoot.querySelector('[name="capacity"]').step = "1";
  modalRoot.querySelector('[name="monthlyFee"]').min = "0";
  modalRoot.querySelector('[name="monthlyFee"]').step = "0.01";
}

async function showAllocationModal() {
  [cachedResidents, cachedRooms] = await Promise.all([api("/api/residents"), api("/api/rooms")]);
  const availableResidents = cachedResidents.filter((resident) => !resident.room_number);
  const availableRooms = cachedRooms.filter((room) => room.occupied < room.capacity);
  openModal("New allocation", "Assign a resident to a room with an available bed.", `
    ${selectField("Resident", "residentId", availableResidents.map((resident) => ({ value: resident.id, label: resident.full_name })), availableResidents.length ? "Select resident" : "No unallocated residents")}
    ${selectField("Room", "roomId", availableRooms.map((room) => ({ value: room.id, label: `Room ${room.room_number} · ${room.capacity - room.occupied} bed(s) free` })), availableRooms.length ? "Select room" : "No beds available")}
    ${field("Check-in date", "checkIn", "date")}`, "Create allocation");
  modalRoot.querySelector('[name="checkIn"]').value = todayISO();
  modalRoot.querySelector('[name="residentId"]').disabled = !availableResidents.length;
  modalRoot.querySelector('[name="roomId"]').disabled = !availableRooms.length;
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

document.addEventListener("click", async (event) => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) {
    event.preventDefault();
    setPage(pageButton.dataset.page);
    return;
  }
  const actionButton = event.target.closest("[data-action]");
  if (actionButton) {
    try {
      if (actionButton.dataset.action === "new-resident") showResidentModal();
      if (actionButton.dataset.action === "new-room") showRoomModal();
      if (actionButton.dataset.action === "new-allocation") await showAllocationModal();
    } catch (error) {
      showToast(error.message, true);
    }
    return;
  }
  if (event.target.closest("[data-close-modal]")) {
    modalRoot.innerHTML = "";
    return;
  }
  const checkoutButton = event.target.closest("[data-checkout]");
  if (checkoutButton && confirm("Check this resident out today?")) {
    try {
      await api(`/api/allocations/${checkoutButton.dataset.checkout}/checkout`, {
        method: "PATCH",
        body: JSON.stringify({ checkOut: todayISO() }),
      });
      showToast("Resident checked out.");
      await renderPage();
    } catch (error) {
      showToast(error.message, true);
    }
  }
});

document.addEventListener("input", (event) => {
  if (event.target.matches(".search-box")) {
    const query = event.target.value.trim().toLowerCase();
    const filtered = cachedResidents.filter((resident) =>
      [resident.full_name, resident.phone, resident.email, resident.course, resident.room_number]
        .some((value) => String(value || "").toLowerCase().includes(query)));
    document.querySelector("#filterable-rows").innerHTML = renderResidentRows(filtered);
  }
});

document.addEventListener("submit", async (event) => {
  if (!event.target.matches(".modal-form")) return;
  event.preventDefault();
  const form = event.target;
  const values = formValues(form);
  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    if (form.elements.fullName) {
      await api("/api/residents", { method: "POST", body: JSON.stringify(values) });
      showToast("Resident added successfully.");
    } else if (form.elements.roomNumber) {
      await api("/api/rooms", { method: "POST", body: JSON.stringify(values) });
      showToast("Room added successfully.");
    } else {
      await api("/api/allocations", { method: "POST", body: JSON.stringify(values) });
      showToast("Room allocated successfully.");
    }
    modalRoot.innerHTML = "";
    await renderPage();
  } catch (error) {
    showToast(error.message, true);
    submitButton.disabled = false;
  }
});

document.querySelector("#today-label").textContent = new Date().toLocaleDateString(undefined, {
  weekday: "short", month: "short", day: "numeric", year: "numeric",
});
setPage("dashboard");

const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createServer } = require("../server");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "hostel-management-"));
const server = createServer({ databasePath: path.join(temporaryDirectory, "test.sqlite") });
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  server.database.close();
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

async function request(route, method = "GET", data) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

test("creates hostel records and reports room occupancy", async () => {
  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /HostelHub/);

  const resident = await request("/api/residents", "POST", {
    fullName: "Avery Patel", phone: "555-0123", course: "Design",
  });
  const room = await request("/api/rooms", "POST", {
    roomNumber: "A-101", roomType: "Double", capacity: 1, monthlyFee: 450,
  });
  assert.equal(resident.status, 201);
  assert.equal(room.status, 201);

  const allocation = await request("/api/allocations", "POST", {
    residentId: resident.body.id, roomId: room.body.id, checkIn: "2026-01-10",
  });
  assert.equal(allocation.status, 201);
  assert.deepEqual(await request("/api/overview"), {
    status: 200,
    body: { rooms: 1, residents: 1, capacity: 1, occupied: 1, available: 0, occupancy: 100 },
  });
});

test("rejects invalid dates and duplicate room numbers", async () => {
  const resident = await request("/api/residents", "POST", {
    fullName: "Casey Morgan", phone: "555-0101",
  });
  const room = await request("/api/rooms", "POST", {
    roomNumber: "C-301", roomType: "Single", capacity: 1, monthlyFee: 500,
  });
  const invalidDate = await request("/api/allocations", "POST", {
    residentId: resident.body.id, roomId: room.body.id, checkIn: "2026-02-31",
  });
  assert.equal(invalidDate.status, 400);
  assert.match(invalidDate.body.error, /valid check-in date/i);

  const duplicateRoom = await request("/api/rooms", "POST", {
    roomNumber: "C-301", roomType: "Single", capacity: 1, monthlyFee: 500,
  });
  assert.equal(duplicateRoom.status, 409);
});

test("prevents over-capacity and duplicate resident allocations", async () => {
  const secondResident = await request("/api/residents", "POST", {
    fullName: "Jordan Lee", phone: "555-0456",
  });
  const room = (await request("/api/rooms")).body[0];
  const fullRoomResult = await request("/api/allocations", "POST", {
    residentId: secondResident.body.id, roomId: room.id, checkIn: "2026-01-11",
  });
  assert.equal(fullRoomResult.status, 400);
  assert.match(fullRoomResult.body.error, /no available beds/i);

  const firstResident = (await request("/api/residents")).body[0];
  const secondRoom = await request("/api/rooms", "POST", {
    roomNumber: "B-201", roomType: "Single", capacity: 2, monthlyFee: 600,
  });
  const duplicateResult = await request("/api/allocations", "POST", {
    residentId: firstResident.id, roomId: secondRoom.body.id, checkIn: "2026-01-11",
  });
  assert.equal(duplicateResult.status, 400);
  assert.match(duplicateResult.body.error, /already has an active/i);
});

test("checking out a resident releases their bed", async () => {
  const allocation = (await request("/api/allocations")).body[0];
  const result = await request(
    `/api/allocations/${allocation.id}/checkout`,
    "PATCH",
    { checkOut: "2026-01-10" },
  );
  assert.equal(result.status, 200);
  const overview = await request("/api/overview");
  assert.equal(overview.body.occupied, 0);
  assert.equal(overview.body.available, 4);
});

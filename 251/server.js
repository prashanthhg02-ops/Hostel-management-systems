const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const publicDirectory = path.join(__dirname, "public");
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

function createDatabase(databasePath) {
  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY,
      room_number TEXT NOT NULL UNIQUE,
      room_type TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      monthly_fee REAL NOT NULL CHECK (monthly_fee >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS residents (
      id INTEGER PRIMARY KEY,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      course TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS allocations (
      id INTEGER PRIMARY KEY,
      resident_id INTEGER NOT NULL REFERENCES residents(id),
      room_id INTEGER NOT NULL REFERENCES rooms(id),
      check_in TEXT NOT NULL,
      check_out TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS allocations_active_room
      ON allocations(room_id) WHERE check_out IS NULL;
    CREATE INDEX IF NOT EXISTS allocations_active_resident
      ON allocations(resident_id) WHERE check_out IS NULL;
  `);
  return db;
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(data));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error("Request body is too large."));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Request body must be valid JSON."));
      }
    });
    request.on("error", reject);
  });
}

function requiredText(value, label, maxLength = 120) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new Error(`${label} is required (maximum ${maxLength} characters).`);
  }
  return value.trim();
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function createServer(options = {}) {
  const db = createDatabase(options.databasePath || path.join(__dirname, "hostel.sqlite"));

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const pathname = decodeURIComponent(url.pathname);

    try {
      if (pathname.startsWith("/api/")) {
        if (request.method === "GET" && pathname === "/api/overview") {
          const rooms = db.prepare(`
            SELECT COUNT(*) AS room_count,
                   COALESCE(SUM(capacity), 0) AS total_beds,
                   COALESCE(SUM((SELECT COUNT(*) FROM allocations a
                     WHERE a.room_id = rooms.id AND a.check_out IS NULL)), 0) AS occupied_beds
            FROM rooms
          `).get();
          const residents = db.prepare("SELECT COUNT(*) AS count FROM residents").get();
          sendJson(response, 200, {
            rooms: rooms.room_count,
            residents: residents.count,
            capacity: rooms.total_beds,
            occupied: rooms.occupied_beds,
            available: rooms.total_beds - rooms.occupied_beds,
            occupancy: rooms.total_beds
              ? Math.round((rooms.occupied_beds / rooms.total_beds) * 100)
              : 0,
          });
          return;
        }

        if (request.method === "GET" && pathname === "/api/residents") {
          const residents = db.prepare(`
            SELECT r.id, r.full_name, r.phone, r.email, r.course, r.created_at,
                   a.room_id, rm.room_number, a.check_in
            FROM residents r
            LEFT JOIN allocations a ON a.resident_id = r.id AND a.check_out IS NULL
            LEFT JOIN rooms rm ON rm.id = a.room_id
            ORDER BY r.full_name COLLATE NOCASE
          `).all();
          sendJson(response, 200, residents);
          return;
        }

        if (request.method === "POST" && pathname === "/api/residents") {
          const body = await readJson(request);
          const name = requiredText(body.fullName, "Resident name", 120);
          const phone = requiredText(body.phone, "Phone number", 40);
          const email = typeof body.email === "string" ? body.email.trim().slice(0, 160) : "";
          const course = typeof body.course === "string" ? body.course.trim().slice(0, 120) : "";
          const result = db.prepare(
            "INSERT INTO residents (full_name, phone, email, course) VALUES (?, ?, ?, ?)",
          ).run(name, phone, email, course);
          sendJson(response, 201, { id: Number(result.lastInsertRowid) });
          return;
        }

        if (request.method === "GET" && pathname === "/api/rooms") {
          const rooms = db.prepare(`
            SELECT rm.id, rm.room_number, rm.room_type, rm.capacity, rm.monthly_fee,
                   COUNT(a.id) AS occupied
            FROM rooms rm
            LEFT JOIN allocations a ON a.room_id = rm.id AND a.check_out IS NULL
            GROUP BY rm.id
            ORDER BY rm.room_number COLLATE NOCASE
          `).all();
          sendJson(response, 200, rooms);
          return;
        }

        if (request.method === "POST" && pathname === "/api/rooms") {
          const body = await readJson(request);
          const number = requiredText(body.roomNumber, "Room number", 30);
          const roomType = requiredText(body.roomType, "Room type", 40);
          const capacity = Number(body.capacity);
          const monthlyFee = Number(body.monthlyFee);
          if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
            throw new Error("Capacity must be a whole number between 1 and 100.");
          }
          if (!Number.isFinite(monthlyFee) || monthlyFee < 0 || monthlyFee > 100000000) {
            throw new Error("Monthly fee must be a non-negative amount.");
          }
          if (db.prepare("SELECT id FROM rooms WHERE room_number = ?").get(number)) {
            sendJson(response, 409, { error: "That room number already exists." });
            return;
          }
          const result = db.prepare(
            "INSERT INTO rooms (room_number, room_type, capacity, monthly_fee) VALUES (?, ?, ?, ?)",
          ).run(number, roomType, capacity, monthlyFee);
          sendJson(response, 201, { id: Number(result.lastInsertRowid) });
          return;
        }

        if (request.method === "GET" && pathname === "/api/allocations") {
          const allocations = db.prepare(`
            SELECT a.id, a.resident_id, a.room_id, a.check_in, a.check_out,
                   r.full_name, rm.room_number, rm.room_type
            FROM allocations a
            JOIN residents r ON r.id = a.resident_id
            JOIN rooms rm ON rm.id = a.room_id
            ORDER BY a.check_out IS NOT NULL, a.check_in DESC, a.id DESC
          `).all();
          sendJson(response, 200, allocations);
          return;
        }

        if (request.method === "POST" && pathname === "/api/allocations") {
          const body = await readJson(request);
          const residentId = Number(body.residentId);
          const roomId = Number(body.roomId);
          const checkIn = requiredText(body.checkIn, "Check-in date", 10);
          if (!Number.isInteger(residentId) || !Number.isInteger(roomId)) {
            throw new Error("Select a resident and a room.");
          }
          if (!isValidDate(checkIn)) {
            throw new Error("Enter a valid check-in date.");
          }

          db.exec("BEGIN IMMEDIATE");
          try {
            if (!db.prepare("SELECT id FROM residents WHERE id = ?").get(residentId)) {
              throw new Error("Resident not found.");
            }
            const room = db.prepare("SELECT id, capacity FROM rooms WHERE id = ?").get(roomId);
            if (!room) throw new Error("Room not found.");
            if (db.prepare("SELECT id FROM allocations WHERE resident_id = ? AND check_out IS NULL").get(residentId)) {
              throw new Error("This resident already has an active room allocation.");
            }
            const count = db.prepare(
              "SELECT COUNT(*) AS count FROM allocations WHERE room_id = ? AND check_out IS NULL",
            ).get(roomId).count;
            if (count >= room.capacity) throw new Error("This room has no available beds.");
            const result = db.prepare(
              "INSERT INTO allocations (resident_id, room_id, check_in) VALUES (?, ?, ?)",
            ).run(residentId, roomId, checkIn);
            db.exec("COMMIT");
            sendJson(response, 201, { id: Number(result.lastInsertRowid) });
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
          return;
        }

        const checkoutMatch = pathname.match(/^\/api\/allocations\/(\d+)\/checkout$/);
        if (request.method === "PATCH" && checkoutMatch) {
          const allocationId = Number(checkoutMatch[1]);
          const body = await readJson(request);
          const checkOut = requiredText(body.checkOut, "Check-out date", 10);
          if (!isValidDate(checkOut)) {
            throw new Error("Enter a valid check-out date.");
          }
          const allocation = db.prepare(
            "SELECT id, check_in FROM allocations WHERE id = ? AND check_out IS NULL",
          ).get(allocationId);
          if (!allocation) {
            sendJson(response, 404, { error: "Active allocation not found." });
            return;
          }
          if (checkOut < allocation.check_in) {
            throw new Error("Check-out date cannot be before check-in.");
          }
          db.prepare("UPDATE allocations SET check_out = ? WHERE id = ?").run(checkOut, allocationId);
          sendJson(response, 200, { ok: true });
          return;
        }

        sendJson(response, 404, { error: "API endpoint not found." });
        return;
      }

      const requestedPath = pathname === "/" ? "/index.html" : pathname;
      const filePath = path.resolve(publicDirectory, `.${requestedPath}`);
      if (!filePath.startsWith(`${publicDirectory}${path.sep}`)) {
        sendJson(response, 403, { error: "Forbidden." });
        return;
      }
      fs.readFile(filePath, (error, content) => {
        if (error) {
          sendJson(response, 404, { error: "Page not found." });
          return;
        }
        response.writeHead(200, {
          "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
        });
        response.end(content);
      });
    } catch (error) {
      if (!response.headersSent) {
        sendJson(response, 400, { error: error.message });
      }
    }
  });

  server.database = db;
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = createServer();
  server.listen(port, () => {
    console.log(`Hostel management system is running at http://localhost:${port}`);
  });
}

module.exports = { createServer };

# HostelHub — Hostel Management System

A lightweight hostel management web app with a persistent SQLite database. It includes a dashboard for occupancy, resident records, room inventory, bed allocations, and resident check-out.

## Requirements

- Node.js 22.5 or newer (uses the built-in `node:sqlite` module)

## Run locally

```powershell
npm start
```

Open [http://localhost:3000](http://localhost:3000). The SQLite database is created as `hostel.sqlite` in the project directory on first run. Set `PORT` to use a different port.

## Tests

```powershell
npm test
```

## Data model

- `residents`: name, contact details, and course/program
- `rooms`: room number, type, bed capacity, and monthly fee
- `allocations`: resident, room, check-in date, and optional check-out date

Room numbers are unique. A resident may have only one active allocation, and rooms cannot be allocated beyond their bed capacity. Allocation history is retained after check-out.

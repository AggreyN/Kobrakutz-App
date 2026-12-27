// Run with: npm test
import assert from "node:assert/strict";
import { dayClosure, daySlots } from "./schedule.js";

const base = {
  now: { date: "2027-01-04", minutes: 9 * 60 }, // Monday 9:00 AM
  settings: { max_days_ahead: 21, slot_step_minutes: 15, min_notice_minutes: 60 },
  hoursByDay: { 1: { start_time: "15:00:00", end_time: "21:00:00" }, 6: { start_time: "10:00:00", end_time: "19:00:00" } },
  timeOff: { "2027-01-09": "Out of town" },
  holidayClosures: { "2027-01-18": "Closed for Martin Luther King, Jr. Day", "2027-01-17": "Closed the day before Martin Luther King, Jr. Day" },
};

// Closures
assert.equal(dayClosure("2027-01-03", base), "That day has passed");
assert.equal(dayClosure("2027-01-05", base), "Closed this day");           // Tuesday, no hours
assert.equal(dayClosure("2027-01-09", base), "Out of town");              // time off
assert.match(dayClosure("2027-01-17", base), /day before/);               // day before holiday
assert.match(dayClosure("2027-01-18", base), /Martin Luther King/);       // holiday
assert.equal(dayClosure("2027-02-15", base), "Not open for booking yet"); // > 21 days
assert.equal(dayClosure("2027-01-11", base), null);                       // normal Monday

// A 45-minute haircut on Monday 3-9 PM with a 4:00-4:45 booking
const day = daySlots("2027-01-11", 45, base, [{ start_time: "16:00:00", end_time: "16:45:00" }]);
const open = day.slots.filter((s) => s.status === "open").map((s) => s.time);
const booked = day.slots.filter((s) => s.status === "booked").map((s) => s.time);
assert.equal(open[0], "15:00");
assert.ok(!open.includes("15:30"), "15:30 would run into the 4:00 booking");
assert.ok(open.includes("15:15"), "15:15 ends exactly at 4:00");
assert.deepEqual(booked, ["16:00", "16:15", "16:30"]);
assert.ok(open.includes("16:45"));
assert.equal(open.at(-1), "20:15"); // last 45-min start that ends by 9:00

// Same-day minimum notice: at 3:30 PM with 60 min notice, nothing before 4:30
const today = daySlots("2027-01-04", 15, { ...base, now: { date: "2027-01-04", minutes: 15 * 60 + 30 } }, []);
assert.equal(today.slots[0].time, "16:30");

// A fully booked day says so
const full = daySlots("2027-01-11", 45, base, [{ start_time: "15:00:00", end_time: "21:00:00" }]);
assert.equal(full.open, 0);
assert.equal(full.reason, "Fully booked");

console.log("All schedule tests passed");

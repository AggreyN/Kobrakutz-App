import test from "node:test";
import assert from "node:assert/strict";
import { nowInTZ, addDays, daysBetween, minutesUntil, toTime, toMinutes, isValidDate, isValidTime } from "../../lib/time.js";
import { prettyTime, prettyDate, shortName } from "../../lib/format.js";

test("the business runs on New York time, in winter and summer", () => {
  assert.deepEqual(nowInTZ(new Date("2027-01-05T03:30:00Z")), { date: "2027-01-04", minutes: 22 * 60 + 30 });
  assert.deepEqual(nowInTZ(new Date("2027-07-05T03:30:00Z")), { date: "2027-07-04", minutes: 23 * 60 + 30 });
});

test("dates roll over months, years and leap days", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(daysBetween("2027-03-13", "2027-03-15"), 2); // clocks change on the 14th
});

test("minutes until a cut, for the cancel cutoff", () => {
  const now = { date: "2027-01-04", minutes: 14 * 60 };
  assert.equal(minutesUntil("2027-01-04", "16:00", now), 120);
  assert.equal(minutesUntil("2027-01-05", "14:00", now), 1440);
  assert.ok(minutesUntil("2027-01-04", "13:59", now) < 0);
});

test("times and names read well", () => {
  assert.equal(toTime(toMinutes("09:05")), "09:05");
  assert.equal(prettyTime("00:15:00"), "12:15 AM");
  assert.equal(prettyTime("15:00"), "3:00 PM");
  assert.equal(prettyDate("2027-01-04"), "Monday, January 4");
  assert.equal(shortName("Jordan Lee Smith"), "Jordan S.");
  assert.equal(isValidTime("24:00"), false);
});

test("only real dates and times are accepted", () => {
  for (const good of ["2027-01-04", "2028-02-29"]) assert.equal(isValidDate(good), true, good);
  for (const bad of ["2027-02-30", "2027-02-29", "2027-13-01", "2027-1-4", "", null, ["2027-01-04"], { a: 1 }]) assert.equal(isValidDate(bad), false, String(bad));
  assert.equal(isValidTime("15:00"), true);
  for (const bad of ["25:00", "15:60", ["15:00"], null]) assert.equal(isValidTime(bad), false, String(bad));
});

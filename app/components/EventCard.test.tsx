// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import EventCard from "./EventCard";
import type { InowoEvent } from "../lib/types";

vi.mock("next/link", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

afterEach(cleanup);

// Issue #54 — EventCard renders name, venue, formatted date, and progress correctly.
describe("EventCard", () => {
  const event: InowoEvent = {
    id: 1,
    organizer: "G".repeat(56),
    name: "DevCon Lagos",
    description: "A great event",
    venue: "Eko Hotel, Lagos",
    date_unix: 1_800_000_000,
    funding_goal: "10000000",
    funding_deadline: null,
    balance: "3000000",
    status: "Active",
  };

  it("renders the event name", () => {
    render(<EventCard event={event} />);
    expect(screen.getByRole("heading", { name: "DevCon Lagos" })).toBeTruthy();
  });

  it("renders the venue", () => {
    render(<EventCard event={event} />);
    expect(screen.getByText("Eko Hotel, Lagos")).toBeTruthy();
  });

  it("renders the formatted date", () => {
    render(<EventCard event={event} />);
    expect(screen.getByText("Jan 15, 2027")).toBeTruthy();
  });

  it("renders the progress percentage for a partially-funded event", () => {
    render(<EventCard event={event} />);
    expect(screen.getByText("30%")).toBeTruthy();
  });
});

const LONG = "Unbrokenwordwithoutanyspaces".repeat(6);

const event = {
  id: 1,
  organizer: "GC7ULAOVNNIP5VP5LRMXXOOIP34IK2I7JN55Z6KVCQYWQ753ZKJRQDWE",
  name: LONG,
  description: LONG,
  venue: `${LONG} hall`,
  date_unix: 1_800_000_000,
  funding_goal: "10000000",
  balance: "0",
  status: "Active",
} as unknown as InowoEvent;

// Issue #79 — a very long event name must not widen the card's grid track.
describe("EventCard with very long values", () => {
  it("wraps the event name anywhere so it can't widen the grid", () => {
    render(<EventCard event={event} />);
    const heading = screen.getByRole("heading", { name: LONG });
    expect(heading.className).toContain("wrap-anywhere");
    expect(heading.className).toContain("min-w-0");
  });

  it("wraps the venue anywhere", () => {
    render(<EventCard event={event} />);
    expect(screen.getByText(`${LONG} hall`).className).toContain("wrap-anywhere");
  });
});

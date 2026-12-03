// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResumeNotice } from "./ResumeNotice";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ResumeNotice", () => {
  it("shows the page it opened at, counting from 1", () => {
    render(<ResumeNotice page={27} onRestart={() => {}} />);
    expect(screen.getByRole("status").textContent).toContain("28 ページから開きました");
  });

  it("goes back to the first page and hides when asked to read from the start", () => {
    const onRestart = vi.fn();
    render(<ResumeNotice page={27} onRestart={onRestart} />);
    fireEvent.click(screen.getByRole("button", { name: "最初から読む" }));
    expect(onRestart).toHaveBeenCalledOnce();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("hides after 5 seconds", () => {
    vi.useFakeTimers();
    render(<ResumeNotice page={27} onRestart={() => {}} />);
    act(() => vi.advanceTimersByTime(4999));
    expect(screen.queryByRole("status")).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("status")).toBeNull();
  });
});

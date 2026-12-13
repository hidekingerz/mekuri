// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UNDO_NOTICE_MS, UndoNotice } from "./UndoNotice";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderNotice() {
  const onUndo = vi.fn();
  const onClose = vi.fn();
  render(
    <UndoNotice
      className="test-notice"
      message="a1 を本棚から出しました"
      onUndo={onUndo}
      onClose={onClose}
    />,
  );
  return { onUndo, onClose };
}

describe("UndoNotice", () => {
  it("tells what was done, as a status", () => {
    renderNotice();
    expect(screen.getByRole("status").textContent).toContain("a1 を本棚から出しました");
  });

  it("undoes when asked", () => {
    const { onUndo, onClose } = renderNotice();
    fireEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect(onUndo).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes without undoing from the close button", () => {
    const { onUndo, onClose } = renderNotice();
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onUndo).not.toHaveBeenCalled();
  });

  it("closes by itself after a while", () => {
    vi.useFakeTimers();
    const { onClose } = renderNotice();
    act(() => vi.advanceTimersByTime(UNDO_NOTICE_MS - 1));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("waits while the pointer is on it or it has focus, and starts over after", () => {
    vi.useFakeTimers();
    const { onClose } = renderNotice();
    const notice = screen.getByRole("status");
    fireEvent.mouseEnter(notice);
    act(() => vi.advanceTimersByTime(UNDO_NOTICE_MS * 2));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseLeave(notice);
    fireEvent.focus(screen.getByRole("button", { name: "元に戻す" }));
    act(() => vi.advanceTimersByTime(UNDO_NOTICE_MS * 2));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.blur(screen.getByRole("button", { name: "元に戻す" }));
    act(() => vi.advanceTimersByTime(UNDO_NOTICE_MS - 1));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useGridSelection } from "./useGridSelection";

// 選択のキー（id）と data-path（パス）が違う本棚と同じ形にする
const ITEMS = [
  { id: "k1", path: "/b/one.zip" },
  { id: "k2", path: "/b/two.zip" },
  { id: "k3", path: "/b/three.zip" },
];

function Harness({
  items = ITEMS,
  onOpen,
}: {
  items?: typeof ITEMS;
  onOpen: (k: string[]) => void;
}) {
  const gridRef = useRef<HTMLUListElement>(null);
  const { selected, handleClick, handleKeyDown } = useGridSelection({
    order: items.map((item) => item.id),
    gridRef,
    onOpen,
    keyOfPath: (path) => items.find((item) => item.path === path)?.id,
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: test harness
    <div data-testid="grid" tabIndex={-1} onKeyDown={handleKeyDown}>
      <ul ref={gridRef}>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              aria-pressed={selected.has(item.id)}
              data-path={item.path}
              onClick={(e) => handleClick(e, item.id)}
            >
              {item.id}
            </button>
          </li>
        ))}
      </ul>
      <button type="button">other</button>
    </div>
  );
}

const pressed = () =>
  screen
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.textContent);

function setup(items = ITEMS) {
  const onOpen = vi.fn();
  const user = userEvent.setup();
  const view = render(<Harness items={items} onOpen={onOpen} />);
  return { onOpen, user, view };
}

afterEach(cleanup);

describe("useGridSelection", () => {
  it("selects one on click, toggles with ⌘ or Ctrl, and selects a range with Shift", async () => {
    const { user } = setup();
    await user.click(screen.getByText("k1"));
    expect(pressed()).toEqual(["k1"]);
    await user.click(screen.getByText("k2"));
    expect(pressed()).toEqual(["k2"]);
    await user.keyboard("{Meta>}");
    await user.click(screen.getByText("k3"));
    await user.keyboard("{/Meta}");
    expect(pressed()).toEqual(["k2", "k3"]);
    await user.keyboard("{Control>}");
    await user.click(screen.getByText("k2"));
    await user.keyboard("{/Control}");
    expect(pressed()).toEqual(["k3"]);
    await user.keyboard("{Shift>}");
    await user.click(screen.getByText("k1"));
    await user.keyboard("{/Shift}");
    // 範囲の起点は最後に足し引きした k2
    expect(pressed()).toEqual(["k1", "k2"]);
  });

  it("opens the selected keys in grid order on Enter", async () => {
    const { user, onOpen } = setup();
    await user.click(screen.getByText("k3"));
    await user.keyboard("{Meta>}");
    await user.click(screen.getByText("k1"));
    await user.keyboard("{/Meta}{Enter}");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(["k1", "k3"]);
  });

  it("opens the focused book on Enter when nothing is selected", async () => {
    const { user, onOpen } = setup();
    screen.getByText("k2").focus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(["k2"]);
  });

  it("does nothing on Enter when the focused path is not in the grid", async () => {
    const { user, onOpen } = setup();
    screen.getByTestId("grid").focus();
    await user.keyboard("{Enter}");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("moves with arrows (left and right step like up and down), Home and End, and focuses the book", async () => {
    const { user } = setup();
    screen.getByTestId("grid").focus();
    await user.keyboard("{ArrowRight}");
    expect(pressed()).toEqual(["k1"]);
    expect(document.activeElement).toBe(screen.getByText("k1"));
    await user.keyboard("{ArrowRight}");
    expect(pressed()).toEqual(["k2"]);
    expect(document.activeElement).toBe(screen.getByText("k2"));
    await user.keyboard("{ArrowLeft}");
    expect(pressed()).toEqual(["k1"]);
    await user.keyboard("{ArrowDown}");
    expect(pressed()).toEqual(["k2"]);
    await user.keyboard("{ArrowUp}");
    expect(pressed()).toEqual(["k1"]);
    await user.keyboard("{End}");
    expect(pressed()).toEqual(["k3"]);
    expect(document.activeElement).toBe(screen.getByText("k3"));
    await user.keyboard("{Home}");
    expect(pressed()).toEqual(["k1"]);
  });

  it("extends the selection with Shift and an arrow", async () => {
    const { user } = setup();
    await user.click(screen.getByText("k1"));
    await user.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
    expect(pressed()).toEqual(["k1", "k2", "k3"]);
  });

  it("starts arrows from the clicked book", async () => {
    const { user } = setup();
    await user.click(screen.getByText("k2"));
    await user.keyboard("{ArrowRight}");
    expect(pressed()).toEqual(["k3"]);
  });

  it("selects all with ⌘A or Ctrl+A and clears with Escape", async () => {
    const { user } = setup();
    await user.click(screen.getByText("k1"));
    await user.keyboard("{Meta>}a{/Meta}");
    expect(pressed()).toEqual(["k1", "k2", "k3"]);
    await user.keyboard("{Escape}");
    expect(pressed()).toEqual([]);
    await user.keyboard("{Control>}a{/Control}");
    expect(pressed()).toEqual(["k1", "k2", "k3"]);
  });

  it("does not select all when Shift or Alt is held with ⌘A", async () => {
    const { user } = setup();
    await user.click(screen.getByText("k1"));
    await user.keyboard("{Meta>}{Shift>}a{/Shift}{/Meta}");
    expect(pressed()).toEqual(["k1"]);
    await user.keyboard("{Meta>}{Alt>}a{/Alt}{/Meta}");
    expect(pressed()).toEqual(["k1"]);
  });

  it("ignores keys pressed on other controls inside the grid", async () => {
    const { user, onOpen } = setup();
    await user.click(screen.getByText("k1"));
    screen.getByText("other").focus();
    await user.keyboard("{Escape}{ArrowRight}");
    expect(pressed()).toEqual(["k1"]);
    await user.keyboard("{Enter}");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("drops books that leave the grid from the selection", async () => {
    const { user, view, onOpen } = setup();
    await user.click(screen.getByText("k1"));
    await user.keyboard("{Meta>}a{/Meta}");
    view.rerender(<Harness items={ITEMS.slice(1)} onOpen={onOpen} />);
    expect(pressed()).toEqual(["k2", "k3"]);
  });
});

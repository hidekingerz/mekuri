// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KEY_BINDINGS, type KeyBinding } from "../../utils/keyBindings";
import { KeyBindingRow } from "./KeyBindingRow";

const plain = (key: string, mods: Partial<KeyBinding> = {}): KeyBinding => ({
  key,
  meta: false,
  alt: false,
  ctrl: false,
  shift: false,
  ...mods,
});

const onChange = vi.fn();
const onReset = vi.fn();

function renderRow() {
  const user = userEvent.setup();
  render(
    <KeyBindingRow
      action="nextPage"
      bindings={DEFAULT_KEY_BINDINGS}
      onChange={onChange}
      onReset={onReset}
    />,
  );
  return user;
}

const startRecording = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole("button", { name: "次のページにキーを追加" }));
  expect(screen.getByText("キーを押してください（Esc で取りやめ）")).toBeTruthy();
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("KeyBindingRow", () => {
  it("shows the assigned keys as keycaps with a remove button", () => {
    renderRow();
    expect(screen.getByText("次のページ")).toBeTruthy();
    expect(screen.getByText("Space").tagName).toBe("KBD");
    expect(screen.getByRole("button", { name: "Space の割り当てを外す" })).toBeTruthy();
  });

  it("adds the pressed key and stops recording", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("k");
    expect(onChange).toHaveBeenCalledWith([plain(" "), plain("k")]);
    expect(screen.queryByText("キーを押してください（Esc で取りやめ）")).toBeNull();
  });

  it("waits through a lone modifier and records the combination", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Meta>}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("キーを押してください（Esc で取りやめ）")).toBeTruthy();
    await user.keyboard("k{/Meta}");
    expect(onChange).toHaveBeenCalledWith([plain(" "), plain("k", { meta: true })]);
  });

  it("cancels with Esc without changing anything", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Escape}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByText("キーを押してください（Esc で取りやめ）")).toBeNull();
  });

  it("refuses a reserved key and keeps recording", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Delete}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("このキーは使えません")).toBeTruthy();
    expect(screen.getByText("キーを押してください（Esc で取りやめ）")).toBeTruthy();
  });

  it("refuses a key another action uses and names that action", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("『次のファイル』で使っています")).toBeTruthy();
    expect(screen.getByText("キーを押してください（Esc で取りやめ）")).toBeTruthy();
  });

  it("cancels when Tab moves focus away", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Tab}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByText("キーを押してください（Esc で取りやめ）")).toBeNull();
  });

  it("removes a key with its × button", async () => {
    const user = renderRow();
    await user.click(screen.getByRole("button", { name: "Space の割り当てを外す" }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("disables 既定 while the row is the default", () => {
    renderRow();
    const reset = screen.getByRole("button", { name: "次のページを既定に戻す" });
    expect((reset as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows なし when nothing is assigned", async () => {
    const user = userEvent.setup();
    render(
      <KeyBindingRow
        action="nextPage"
        bindings={{ ...DEFAULT_KEY_BINDINGS, nextPage: [] }}
        onChange={onChange}
        onReset={onReset}
      />,
    );
    expect(screen.getByText("なし")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "次のページを既定に戻す" }));
    expect(onReset).toHaveBeenCalled();
  });
});

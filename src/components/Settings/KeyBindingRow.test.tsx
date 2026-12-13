// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_KEY_BINDINGS, type KeyBinding, type KeyBindings } from "../../utils/keyBindings";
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

function renderRow(bindings: KeyBindings = DEFAULT_KEY_BINDINGS) {
  const user = userEvent.setup();
  render(
    <KeyBindingRow action="nextPage" bindings={bindings} onChange={onChange} onReset={onReset} />,
  );
  return user;
}

const PROMPT = "キーを押してください（Esc で取りやめ）";
const prompt = () => screen.queryByRole("status");
const addButton = () => screen.getByRole("button", { name: "次のページにキーを追加" });

const startRecording = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(addButton());
  expect(prompt()?.textContent).toBe(PROMPT);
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
    expect(prompt()).toBeNull();
  });

  it("waits through a lone modifier and records the combination", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Meta>}");
    expect(onChange).not.toHaveBeenCalled();
    expect(prompt()?.textContent).toBe(PROMPT);
    await user.keyboard("k{/Meta}");
    expect(onChange).toHaveBeenCalledWith([plain(" "), plain("k", { meta: true })]);
  });

  it("cancels with Esc without changing anything", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Escape}");
    expect(onChange).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
  });

  it("refuses a reserved key and keeps recording", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Delete}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("このキーは使えません")).toBeTruthy();
    expect(prompt()?.textContent).toBe(PROMPT);
  });

  it("refuses a key another action uses and names that action", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("『次のファイル』で使っています")).toBeTruthy();
    expect(prompt()?.textContent).toBe(PROMPT);
  });

  for (const tab of ["{Tab}", "{Shift>}{Tab}{/Shift}"]) {
    it(`cancels on ${tab} and keeps focus on the row's 追加`, async () => {
      const user = renderRow();
      await startRecording(user);
      await user.keyboard(tab);
      expect(onChange).not.toHaveBeenCalled();
      expect(prompt()).toBeNull();
      expect(document.activeElement).toBe(addButton());
    });
  }

  it("dead keys are refused", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard("{Dead}");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText("このキーは使えません")).toBeTruthy();
  });

  it("removes a key with its × button and moves focus to 追加", async () => {
    const user = renderRow();
    await user.click(screen.getByRole("button", { name: "Space の割り当てを外す" }));
    expect(onChange).toHaveBeenCalledWith([]);
    expect(document.activeElement).toBe(addButton());
  });

  it("does not duplicate a key the row already has", async () => {
    const user = renderRow();
    await startRecording(user);
    await user.keyboard(" ");
    expect(onChange).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
    expect(screen.getAllByText("Space")).toHaveLength(1);
  });

  it("removes only the key whose × was pressed when the row has several", async () => {
    const user = renderRow({ ...DEFAULT_KEY_BINDINGS, nextPage: [plain(" "), plain("j")] });
    await user.click(screen.getByRole("button", { name: "J の割り当てを外す" }));
    expect(onChange).toHaveBeenCalledWith([plain(" ")]);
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
    expect(onReset).toHaveBeenCalledWith(DEFAULT_KEY_BINDINGS);
    expect(document.activeElement).toBe(addButton());
  });

  describe("既定 that takes keys back from other actions", () => {
    const taken: KeyBindings = {
      ...DEFAULT_KEY_BINDINGS,
      nextPage: [plain("j")],
      prevPage: [],
      lastPage: [plain("End"), plain(" ")],
      prevFile: [plain(" ", { shift: true })],
    };
    const NOTICE = "「Space」を『最後のページ』から外しました";
    const resetButton = () => screen.getByRole("button", { name: "次のページを既定に戻す" });

    it("passes every action's bindings and says which keys it removed", async () => {
      const user = renderRow(taken);
      await user.click(resetButton());
      expect(onReset).toHaveBeenCalledWith({
        ...taken,
        nextPage: [plain(" ")],
        lastPage: [plain("End")],
      });
      const notice = screen.getByText(NOTICE);
      expect(notice.getAttribute("aria-live")).toBe("polite");
      // エラーではないので、エラーの見た目にしない
      expect(notice.className).not.toContain("--error");
    });

    it("joins several removed keys with 、", async () => {
      const user = renderRow({
        ...taken,
        nextFile: [plain(" ")],
        lastPage: [plain(" ")],
        prevFile: [],
      });
      await user.click(resetButton());
      // 既定の Space を、両方の操作から外す
      expect(
        screen.getByText(
          "「Space」を『最後のページ』から外しました、「Space」を『次のファイル』から外しました",
        ),
      ).toBeTruthy();
    });

    it("shows nothing when no other action used the default keys", async () => {
      const user = renderRow({ ...DEFAULT_KEY_BINDINGS, nextPage: [plain("j")] });
      await user.click(resetButton());
      expect(screen.queryByText(/から外しました/)).toBeNull();
    });

    it("clears the notice on 追加", async () => {
      const user = renderRow(taken);
      await user.click(resetButton());
      await user.click(addButton());
      expect(screen.queryByText(NOTICE)).toBeNull();
    });

    it("clears the notice on ×", async () => {
      const user = renderRow(taken);
      await user.click(resetButton());
      await user.click(screen.getByRole("button", { name: "J の割り当てを外す" }));
      expect(screen.queryByText(NOTICE)).toBeNull();
    });

    it("shows a refused key as an error", async () => {
      const user = renderRow();
      await startRecording(user);
      await user.keyboard("{Delete}");
      expect(screen.getByText("このキーは使えません").className).toContain("--error");
    });
  });
});

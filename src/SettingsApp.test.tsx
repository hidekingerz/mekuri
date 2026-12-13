// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readKeyBindingsSetting,
  readWheelIntervalSetting,
  saveKeyBindings,
  saveWheelIntervalMs,
} from "./api/viewerInputSettings";
import SettingsApp from "./SettingsApp";
import { DEFAULT_KEY_BINDINGS, VIEWER_ACTIONS, type ViewerAction } from "./utils/keyBindings";

vi.mock("./api/viewerInputSettings", () => ({
  readKeyBindingsSetting: vi.fn(),
  readWheelIntervalSetting: vi.fn(),
  saveKeyBindings: vi.fn(async () => {}),
  saveWheelIntervalMs: vi.fn(async () => {}),
}));

const mockedKeys = vi.mocked(readKeyBindingsSetting);
const mockedWheel = vi.mocked(readWheelIntervalSetting);

function loads(repairedActions: ViewerAction[], wheelRepaired: boolean) {
  mockedKeys.mockResolvedValue({
    bindings: structuredClone(DEFAULT_KEY_BINDINGS),
    repaired: repairedActions.length > 0,
    repairedActions,
  });
  mockedWheel.mockResolvedValue({ ms: 200, repaired: wheelRepaired });
}

const NOTICE_START = "保存されていた設定に読めない値があったため";
const notice = () => screen.queryByText(new RegExp(NOTICE_START));

beforeEach(() => loads([], false));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SettingsApp: repaired saved values", () => {
  it("says nothing when the saved values were usable", async () => {
    render(<SettingsApp />);
    await screen.findByRole("heading", { name: "キーの割り当て" });
    expect(notice()).toBeNull();
  });

  it("names the repaired actions and the wheel interval in one status line", async () => {
    loads(["pageLeft", "nextFile"], true);
    render(<SettingsApp />);
    const line = await screen.findByRole("status");
    expect(line.textContent).toBe(
      "保存されていた設定に読めない値があったため、その値を使わずに開きました（左のページへ、次のファイル、ホイールの間隔）。",
    );
    // main の先頭に置く
    expect(line.parentElement?.tagName).toBe("MAIN");
    expect(line.previousElementSibling?.tagName).toBe("H1");
  });

  it("sums up every action instead of listing all their names", async () => {
    loads([...VIEWER_ACTIONS], false);
    render(<SettingsApp />);
    expect((await screen.findByRole("status")).textContent).toBe(
      "保存されていた設定に読めない値があったため、その値を使わずに開きました（キーの割り当てすべて）。",
    );
  });

  it("names only the wheel interval when only it was repaired", async () => {
    loads([], true);
    render(<SettingsApp />);
    expect((await screen.findByRole("status")).textContent).toBe(
      "保存されていた設定に読めない値があったため、その値を使わずに開きました（ホイールの間隔）。",
    );
  });

  it("clears the line once a key change is saved", async () => {
    loads(["pageLeft"], false);
    const user = userEvent.setup();
    render(<SettingsApp />);
    await screen.findByRole("status");
    await user.click(screen.getByRole("button", { name: "Home の割り当てを外す" }));
    expect(saveKeyBindings).toHaveBeenCalled();
    expect(notice()).toBeNull();
  });

  it("clears the line once a wheel interval is saved, but not for an invalid entry", async () => {
    loads([], true);
    render(<SettingsApp />);
    await screen.findByRole("status");
    const field = screen.getByRole("textbox", { name: "ページを送る間隔" });
    fireEvent.change(field, { target: { value: "abc" } });
    fireEvent.blur(field);
    expect(notice()).not.toBeNull();
    fireEvent.change(field, { target: { value: "300" } });
    fireEvent.blur(field);
    expect(saveWheelIntervalMs).toHaveBeenCalledWith(300);
    expect(notice()).toBeNull();
  });
});

describe("SettingsApp: saving fails", () => {
  it("says the key change was not saved and puts the keys back as they were saved", async () => {
    vi.mocked(saveKeyBindings).mockRejectedValueOnce(new Error("disk full"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    render(<SettingsApp />);
    const remove = await screen.findByRole("button", { name: "Home の割り当てを外す" });
    await user.click(remove);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("キーの割り当てを保存できませんでした: disk full");
    expect(screen.getByRole("button", { name: "Home の割り当てを外す" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("alert")).toBeNull();
    errors.mockRestore();
  });

  it("says the wheel interval was not saved and puts the field back to the saved value", async () => {
    vi.mocked(saveWheelIntervalMs).mockRejectedValueOnce(new Error("disk full"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<SettingsApp />);
    const field = await screen.findByRole("textbox", { name: "ページを送る間隔" });
    fireEvent.change(field, { target: { value: "350" } });
    fireEvent.blur(field);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("ホイールの間隔を保存できませんでした: disk full");
    expect(
      (screen.getByRole("textbox", { name: "ページを送る間隔" }) as HTMLInputElement).value,
    ).toBe("200");
    errors.mockRestore();
  });

  it("clears the message once a later change is saved", async () => {
    vi.mocked(saveKeyBindings).mockRejectedValueOnce(new Error("disk full"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    render(<SettingsApp />);
    await user.click(await screen.findByRole("button", { name: "Home の割り当てを外す" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Home の割り当てを外す" }));
    await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    errors.mockRestore();
  });
});

describe("SettingsApp: rows", () => {
  it("lists 前のページ (⇧Space) right after 次のページ", async () => {
    render(<SettingsApp />);
    const items = within(await screen.findByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(VIEWER_ACTIONS.length);
    expect(items[0].textContent).toContain("次のページ");
    expect(items[1].textContent).toContain("前のページ");
    expect(within(items[1]).getByRole("button", { name: "⇧Space の割り当てを外す" })).toBeTruthy();
  });
});

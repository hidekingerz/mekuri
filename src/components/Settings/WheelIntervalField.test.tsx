// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WheelIntervalField } from "./WheelIntervalField";

afterEach(cleanup);

function setup(initialMs = 200) {
  const onChange = vi.fn();
  render(<WheelIntervalField initialMs={initialMs} onChange={onChange} />);
  const field = screen.getByRole("textbox", { name: "ページを送る間隔" });
  /** 1 文字ずつ打つ（打っている途中の値で保存しないことを見るため） */
  const typeEach = (text: string) => {
    let value = "";
    fireEvent.change(field, { target: { value } });
    for (const ch of text) {
      value += ch;
      fireEvent.change(field, { target: { value } });
    }
  };
  const error = () => screen.queryByText("0 から 1000 の整数で入れてください");
  return { field, onChange, typeEach, error };
}

describe("WheelIntervalField", () => {
  it("does not save or complain while typing, and saves the final value on Enter", () => {
    const { field, onChange, typeEach, error } = setup();
    typeEach("1200");
    expect(onChange).not.toHaveBeenCalled();
    expect(error()).toBeNull();
    expect(field.getAttribute("aria-invalid")).toBe("false");

    fireEvent.change(field, { target: { value: "120" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith(120);
  });

  it("saves when the field loses focus", () => {
    const { field, onChange, typeEach } = setup();
    typeEach("350");
    fireEvent.blur(field);
    expect(onChange).toHaveBeenCalledWith(350);
  });

  it("does not save an out-of-range value and shows why, until the field is edited again", () => {
    const { field, onChange, typeEach, error } = setup();
    typeEach("1200");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(error()).not.toBeNull();
    expect(field.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(field, { target: { value: "120" } });
    expect(error()).toBeNull();
  });

  it("treats an empty field as invalid only when leaving it", () => {
    const { field, onChange, error } = setup();
    fireEvent.change(field, { target: { value: "" } });
    expect(error()).toBeNull();
    fireEvent.blur(field);
    expect(error()).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not save again when leaving the field without editing it", () => {
    const { field, onChange } = setup();
    fireEvent.blur(field);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("accepts full-width digits", () => {
    const { field, onChange } = setup();
    fireEvent.change(field, { target: { value: "３５０" } });
    fireEvent.blur(field);
    expect(onChange).toHaveBeenCalledWith(350);
  });
});

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const actions = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/features/admin-content/actions", () => ({
  createCategoryAction: actions.create,
  saveCategoryAction: actions.update,
  deleteCategoryAction: actions.remove,
}));
import { CategoryForm } from "./category-form";
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
describe("category form", () => {
  it("disables repeated submission while the action is pending and displays feedback", async () => {
    let resolve: (result: {
      success: boolean;
      message: string;
    }) => void = () => {};
    actions.create.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    render(<CategoryForm />);
    fireEvent.change(screen.getByLabelText("Nama kategori"), {
      target: { value: "Makanan" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Tambah kategori" }));
    expect(
      await screen.findByRole("button", { name: "Menyimpan…" }),
    ).toBeDisabled();
    expect(actions.create).toHaveBeenCalledOnce();
    await act(async () =>
      resolve({ success: true, message: "Kategori berhasil disimpan." }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Kategori berhasil disimpan.",
    );
  });
});

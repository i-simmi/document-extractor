import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ReviewForm, type ReviewFormProps } from "../src/components/ReviewForm.tsx";

/** The invoice from the samples whose line items do not add up to its subtotal. */
const fields = {
  supplier_name: "Kestrel Logistics GmbH",
  supplier_tax_id: "DE 811 223 344",
  invoice_number: "KL-88310",
  invoice_date: "2026-02-05",
  due_date: "2026-03-05",
  currency: "USD",
  line_items: [
    { description: "Pallet hire", quantity: "3", unit_price: "25.00", amount: "75.00" },
    { description: "Forklift day rate", quantity: "1", unit_price: "180.00", amount: "180.00" },
  ],
  subtotal: "290.00",
  tax: "29.00",
  total: "319.00",
};

const evidence = { subtotal: "Subtotal: 290.00", total: "Total: 319.00" };

const warnings = [
  {
    field: "subtotal",
    code: "line_items_mismatch",
    message: "The line items add up to 255.00, but the subtotal says 290.00.",
  },
];

/** A field by its label. Required fields carry a "(needed for export)" note after the name. */
function field(label: string): HTMLElement {
  const note = " \\(needed for export\\)";
  return screen.getByLabelText(new RegExp(`^${label}(${note})?$`));
}

function renderForm(overrides: Partial<ReviewFormProps> = {}) {
  const props: ReviewFormProps = {
    documentType: "invoice",
    fields,
    evidence,
    warnings,
    busy: false,
    acknowledged: false,
    onAcknowledge: vi.fn(),
    onSave: vi.fn(),
    onApproveNext: vi.fn(),
    ...overrides,
  };
  render(<ReviewForm {...props} />);
  return props;
}

describe("ReviewForm", () => {
  it("shows a field for each schema field, with the export-required ones marked", () => {
    renderForm();
    expect(field("Supplier")).toHaveValue("Kestrel Logistics GmbH");
    expect(field("Total")).toHaveValue("319.00");
    expect(screen.getAllByText("(needed for export)", { selector: ".required" })).toHaveLength(5);
  });

  it("puts a warning under the field it belongs to and links the two for assistive technology", () => {
    renderForm();
    const subtotal = screen.getByLabelText("Subtotal");
    const description = subtotal.getAttribute("aria-describedby") ?? "";
    expect(subtotal).toHaveAttribute("aria-invalid", "true");
    const warningText = screen.getByText(/add up to 255.00/);
    expect(description.split(" ")).toContain(warningText.id);
  });

  it("shows the source text of a field while it has focus", async () => {
    renderForm();
    const user = userEvent.setup();
    expect(screen.queryByText(/Read from/)).not.toBeInTheDocument();
    await user.click(field("Total"));
    expect(screen.getByText(/Read from/)).toHaveTextContent("Total: 319.00");
  });

  it("sends only the changed fields, and sends a cleared field as null", async () => {
    const onSave = vi.fn();
    renderForm({ onSave });
    const user = userEvent.setup();
    await user.clear(field("Supplier"));
    await user.clear(screen.getByLabelText("Tax"));
    await user.type(screen.getByLabelText("Tax"), "28.00");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSave).toHaveBeenCalledWith({ supplier_name: null, tax: "28.00" });
  });

  it("keeps save disabled while nothing has changed", () => {
    renderForm();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("edits a line item and reports the whole line list back", async () => {
    const onSave = vi.fn();
    renderForm({ onSave });
    const user = userEvent.setup();
    const amount = screen.getByLabelText("Line items 2, Amount");
    await user.clear(amount);
    await user.type(amount, "170.00");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    const saved = onSave.mock.calls[0]?.[0] as { line_items: { amount: string | null }[] };
    expect(saved.line_items[1]?.amount).toBe("170.00");
    expect(saved.line_items[0]?.amount).toBe("75.00");
  });

  it("does not approve while a warning is unacknowledged, and enables it once the box is ticked", () => {
    const { rerender } = render(
      <ReviewForm
        documentType="invoice"
        fields={fields}
        evidence={evidence}
        warnings={warnings}
        busy={false}
        acknowledged={false}
        onAcknowledge={vi.fn()}
        onSave={vi.fn()}
        onApproveNext={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Approve and next" })).toBeDisabled();
    rerender(
      <ReviewForm
        documentType="invoice"
        fields={fields}
        evidence={evidence}
        warnings={warnings}
        busy={false}
        acknowledged={true}
        onAcknowledge={vi.fn()}
        onSave={vi.fn()}
        onApproveNext={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Approve and next" })).toBeEnabled();
  });

  it("Ctrl+Enter sends the pending changes to the approve-and-next action", () => {
    const onApproveNext = vi.fn();
    renderForm({ onApproveNext, warnings: [], acknowledged: false });
    const total = field("Total");
    fireEvent.change(total, { target: { value: "319.50" } });
    fireEvent.keyDown(total, { key: "Enter", ctrlKey: true });
    expect(onApproveNext).toHaveBeenCalledWith({ total: "319.50" });
  });
});

// Categories are either EXPENSE or INCOME
export type TransactionType = "EXPENSE" | "INCOME";

// A transaction can also be a TRANSFER between two of your own accounts
// (paying a card bill, withdrawing cash, topping up a wallet). It has no category
// and isn't counted as income or spending.
// PAYBACK is a friend paying back their share of a split bill you paid: money into
// an account that isn't income.
export type TransactionKind = TransactionType | "TRANSFER" | "PAYBACK";

export type PaymentMethod = "UPI" | "CREDIT_CARD" | "DEBIT_CARD" | "NET_BANKING" | "CASH";

// What the form sends to Evolyn-API
export interface TransactionInput {
    accountId: string;
    toAccountId?: string; // TRANSFER only
    type: TransactionKind;
    amount: number;
    transactionDate: string; // "YYYY-MM-DD"
    categoryId?: string; // not used for TRANSFER
    merchant: string;
    notes?: string;
    paymentMethod: PaymentMethod;
    // Split EXPENSE only: amount is the whole bill you paid, myShare your part of it
    // (what spending reports count). splitPeople includes you; splitNames are who owes you.
    myShare?: number;
    splitPeople?: number;
    splitNames?: string[];
    debtId?: string; // PAYBACK only: whose share this pays back
}

// One friend's part of a split bill
export interface Debt {
    debtId: string;
    name: string | null; // null when no names were given: show "Friends"
    amount: number;
    paid: number;
    remaining: number;
}

// What Evolyn-API returns for each saved row
export interface Transaction extends TransactionInput {
    transactionId: string;
    categoryName: string;
    categoryIcon: string;
    categoryColor: string;
    accountName: string;
    accountLast4: string | null;
    toAccountName: string | null;
    toAccountLast4: string | null;
    source: "MANUAL" | "SMS" | "STATEMENT";
    createdAt: string;
    updatedAt: string;
    myShare: number | null;
    splitPeople: number | null;
    debtId: string | null;
    debtName: string | null; // PAYBACK: who paid you back
    paybackForId: string | null; // PAYBACK: the split expense
    paybackFor: string | null; // PAYBACK: that expense's merchant
    debts: Debt[] | null; // split EXPENSE, when one transaction is fetched; null in lists
}

// GET /transactions/owed: what friends still owe you, newest bill first
export interface OwedItem extends Debt {
    transactionId: string;
    merchant: string;
    transactionDate: string;
}

export interface Owed {
    total: number;
    people: number;
    bills: number;
    items: OwedItem[];
}

// What a row counts as in spending: your share of a split bill, else the whole amount
export const spentAmount = (t: Pick<Transaction, "amount" | "myShare">) => Number(t.myShare ?? t.amount);

export interface TransactionFilters {
    type?: TransactionKind;
    categoryId?: string;
    accountId?: string;
    from?: string;
    to?: string;
    page?: number;
    size?: number;
}

export interface Page<T> {
    items: T[];
    page: number; // 0-based
    size: number;
    totalItems: number;
    totalPages: number;
}

// Categories are per-user and editable now: see API/Expenses/Categories.

export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
    { value: "UPI", label: "UPI" },
    { value: "CREDIT_CARD", label: "Credit card" },
    { value: "DEBIT_CARD", label: "Debit card" },
    { value: "NET_BANKING", label: "Bank transfer" },
    { value: "CASH", label: "Cash" },
];

export const paymentMethodLabel = (value: string) =>
    PAYMENT_METHODS.find((m) => m.value === value)?.label ?? value;

export const TYPE_LABELS: Record<TransactionKind, string> = {
    EXPENSE: "Expense",
    INCOME: "Income",
    TRANSFER: "Transfer",
    PAYBACK: "Paid back",
};

export const debtLabel = (name: string | null) => name ?? "Friends";

import "../Expenses.scss";
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useStore } from "../../../Store/GlobalStore/GlobalStore";
import {
    createTransaction,
    deleteTransaction,
    getOwed,
    getTransaction,
    updateTransaction,
} from "../../../API/Expenses/Transactions/api";
import { getAccounts } from "../../../API/Expenses/Accounts/api";
import { Account, AccountType, accountLabel } from "../../../API/Expenses/Accounts/types";
import { getCategories } from "../../../API/Expenses/Categories/api";
import { Category } from "../../../API/Expenses/Categories/types";
import {
    OwedItem,
    PAYMENT_METHODS,
    PaymentMethod,
    TYPE_LABELS,
    TransactionInput,
    TransactionKind,
    debtLabel,
} from "../../../API/Expenses/Transactions/types";
import { formatDate, formatInr, todayLocal } from "../utils";
import { FormSkeleton } from "../Skeletons";

// A sensible payment method when the user picks an account
const defaultMethodFor = (accountType: AccountType): PaymentMethod =>
    accountType === "CREDIT_CARD" ? "CREDIT_CARD" : accountType === "CASH" ? "CASH" : "UPI";

/**
 * One component for both screens:
 *   /expenses/transactions/new         -> Add
 *   /expenses/transactions/:id/edit    -> Edit (loads the row first, adds Delete)
 *   /expenses/transactions/new?debt=…  -> Paid back, with that friend picked
 *
 * An expense can be split: the amount is what you paid, "your share" is what counts
 * as spending, and the rest is owed to you until friends record a "Paid back".
 */

// Where a friend's payback usually lands: the first account that isn't a credit card
const paybackAccount = (list: Account[]) =>
    (list.find((a) => a.accountType !== "CREDIT_CARD") ?? list[0])?.accountId ?? "";

// Your share when a bill is split equally, to the paisa
const equalShare = (amount: number, people: number) => Math.round((amount / people) * 100) / 100;
const TransactionForm = () => {
    const { state } = useStore();
    const userId: string = state.userDetails?.id;
    const navigate = useNavigate();
    const { transactionId } = useParams();
    const [searchParams] = useSearchParams();
    const presetDebt = searchParams.get("debt");
    const isEdit = Boolean(transactionId);

    const [accounts, setAccounts] = useState<Account[] | null>(null);
    const [allCategories, setAllCategories] = useState<Category[]>([]);
    const [loadError, setLoadError] = useState("");

    // Form fields
    const [type, setType] = useState<TransactionKind>("EXPENSE");
    const [toAccountId, setToAccountId] = useState(""); // TRANSFER only
    const [amount, setAmount] = useState("");
    const [categoryId, setCategoryId] = useState("");
    const [merchant, setMerchant] = useState("");
    const [notes, setNotes] = useState("");
    const [accountId, setAccountId] = useState("");
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI");
    const [transactionDate, setTransactionDate] = useState(todayLocal());

    // Split EXPENSE
    const [split, setSplit] = useState(false);
    const [people, setPeople] = useState(2);
    const [equal, setEqual] = useState(true);
    const [customShare, setCustomShare] = useState("");
    const [names, setNames] = useState<string[]>([]);
    const [nameDraft, setNameDraft] = useState("");

    // PAYBACK: what friends owe, and whose share is being paid back
    const [owed, setOwed] = useState<OwedItem[] | null>(null);
    const [debtId, setDebtId] = useState("");

    const [errors, setErrors] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);

    // Load accounts and categories (and, when editing, the transaction itself)
    useEffect(() => {
        if (!userId) return;
        const load = async () => {
            const [accountsResult, categoriesResult] = await Promise.all([
                getAccounts(userId),
                getCategories(userId),
            ]);
            if (!accountsResult.ok || !accountsResult.data) {
                setLoadError(accountsResult.errors.join(", "));
                return;
            }
            if (!categoriesResult.ok || !categoriesResult.data) {
                setLoadError(categoriesResult.errors.join(", "));
                return;
            }
            const list = accountsResult.data;
            const cats = categoriesResult.data;
            setAllCategories(cats);
            setAccounts(list);

            if (!transactionId) {
                if (list.length > 0) {
                    setAccountId(list[0].accountId);
                    setPaymentMethod(defaultMethodFor(list[0].accountType));
                }
                setCategoryId(cats.find((c) => c.type === "EXPENSE")?.categoryId ?? "");
                if (presetDebt) {
                    // "Paid back" from a split bill or the dashboard
                    setType("PAYBACK");
                    setCategoryId("");
                    setPaymentMethod("UPI");
                    setAccountId(paybackAccount(list));
                    const r = await getOwed(userId);
                    const items = r.ok && r.data ? r.data.items : [];
                    setOwed(items);
                    const item = items.find((i) => i.debtId === presetDebt);
                    if (item) {
                        setDebtId(item.debtId);
                        setAmount(String(item.remaining));
                    }
                }
                return;
            }

            const t = await getTransaction(transactionId, userId);
            if (!t.ok || !t.data) {
                setLoadError(t.errors.join(", "));
                return;
            }
            setType(t.data.type);
            setAmount(String(t.data.amount));
            setCategoryId(t.data.categoryId ?? "");
            setMerchant(t.data.merchant);
            setNotes(t.data.notes ?? "");
            setAccountId(t.data.accountId);
            setToAccountId(t.data.toAccountId ?? "");
            setPaymentMethod(t.data.paymentMethod);
            setTransactionDate(t.data.transactionDate);

            if (t.data.myShare != null && t.data.splitPeople) {
                const isEqual = Number(t.data.myShare) === equalShare(Number(t.data.amount), t.data.splitPeople);
                setSplit(true);
                setPeople(t.data.splitPeople);
                setEqual(isEqual);
                setCustomShare(String(t.data.myShare));
                setNames((t.data.debts ?? []).map((d) => d.name).filter((n): n is string => Boolean(n)));
            }
            if (t.data.type === "PAYBACK" && t.data.debtId) {
                const r = await getOwed(userId);
                const items = r.ok && r.data ? r.data.items : [];
                // This payback's own amount counts as still owed while it's being edited
                const own = Number(t.data.amount);
                const found = items.find((i) => i.debtId === t.data!.debtId);
                const item: OwedItem = found
                    ? { ...found, remaining: Number(found.remaining) + own }
                    : {
                          debtId: t.data.debtId, name: t.data.debtName === "Friends" ? null : t.data.debtName,
                          amount: own, paid: 0, remaining: own,
                          transactionId: t.data.paybackForId ?? "", merchant: t.data.paybackFor ?? "",
                          transactionDate: t.data.transactionDate,
                      };
                setOwed([item, ...items.filter((i) => i.debtId !== item.debtId)]);
                setDebtId(t.data.debtId);
            }
        };
        load();
    }, [userId, transactionId, presetDebt]);

    const isTransfer = type === "TRANSFER";
    const isPayback = type === "PAYBACK";
    const isExpense = type === "EXPENSE";

    // The user's own categories for the chosen type (transfers and paybacks have none)
    const categories = isTransfer || isPayback ? [] : allCategories.filter((c) => c.type === type);

    // Split maths, shown live
    const amountNum = Number(amount) || 0;
    const showSplit = isExpense && split;
    const myShare = equal ? equalShare(amountNum, people) : Number(customShare) || 0;
    const owedToYou = Math.max(0, Math.round((amountNum - myShare) * 100) / 100);
    const shareTooBig = showSplit && amountNum > 0 && myShare >= amountNum;
    const tooManyNames = showSplit && names.length > people - 1;

    // Paid back: the friend picked and what they still owe
    const debt = owed?.find((i) => i.debtId === debtId) ?? null;
    const paybackLeft = debt ? Math.round((Number(debt.remaining) - amountNum) * 100) / 100 : 0;

    const addName = () => {
        const name = nameDraft.trim().replace(/\s+/g, " ");
        if (!name) return;
        if (names.some((n) => n.toLowerCase() === name.toLowerCase())) {
            setNameDraft("");
            return;
        }
        const next = [...names, name];
        setNames(next);
        if (next.length > people - 1) setPeople(next.length + 1); // naming someone adds them
        setNameDraft("");
    };

    const pickDebt = (item: OwedItem) => {
        setDebtId(item.debtId);
        setAmount(String(item.remaining));
    };

    // A sensible "to" account for a transfer: a credit card (paying its bill) if there
    // is one, otherwise any other account
    const defaultToAccount = (fromId: string) =>
        (accounts ?? []).find((a) => a.accountId !== fromId && a.accountType === "CREDIT_CARD")?.accountId ??
        (accounts ?? []).find((a) => a.accountId !== fromId)?.accountId ??
        "";

    const switchType = (next: TransactionKind) => {
        setType(next);
        if (next === "TRANSFER") {
            setCategoryId("");
            if (!toAccountId || toAccountId === accountId) setToAccountId(defaultToAccount(accountId));
            setPaymentMethod("NET_BANKING");
        } else if (next === "PAYBACK") {
            setCategoryId("");
            setPaymentMethod("UPI");
            if (!isEdit && accounts) setAccountId(paybackAccount(accounts));
            if (owed === null) {
                getOwed(userId).then((r) => setOwed(r.ok && r.data ? r.data.items : []));
            }
        } else {
            setCategoryId(allCategories.find((c) => c.type === next)?.categoryId ?? "");
        }
    };

    const changeAccount = (id: string) => {
        setAccountId(id);
        if (isTransfer && id === toAccountId) setToAccountId(defaultToAccount(id));
        const account = accounts?.find((a) => a.accountId === id);
        if (account && !isTransfer && !isPayback) setPaymentMethod(defaultMethodFor(account.accountType));
    };

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (shareTooBig) {
            setErrors(["Your share must be less than the amount you paid"]);
            return;
        }
        if (tooManyNames) {
            setErrors([`You named ${names.length} people, but only ${people - 1} others shared the bill`]);
            return;
        }
        if (isPayback && !debt) {
            setErrors(["Choose who paid you back"]);
            return;
        }
        setSaving(true);
        setErrors([]);

        const input: TransactionInput = {
            type,
            amount: Number(amount),
            categoryId: isTransfer || isPayback ? undefined : categoryId,
            toAccountId: isTransfer ? toAccountId : undefined,
            // A payback is named after who paid; the server sets the same name
            merchant: isPayback && debt ? `${debtLabel(debt.name)} paid you back` : merchant.trim(),
            notes: notes.trim() || undefined,
            accountId,
            paymentMethod,
            transactionDate,
            ...(showSplit ? { myShare, splitPeople: people, splitNames: names } : {}),
            ...(isPayback ? { debtId } : {}),
        };
        const result = transactionId
            ? await updateTransaction(transactionId, input, userId)
            : await createTransaction(input, userId);

        setSaving(false);
        if (result.ok && result.data) {
            navigate(`/expenses/transactions/${result.data.transactionId}`);
        } else {
            setErrors(result.errors);
        }
    };

    const handleDelete = async () => {
        if (!transactionId) return;
        if (!window.confirm(`Delete ${merchant || "this transaction"}? This cannot be undone.`)) return;
        const result = await deleteTransaction(transactionId, userId);
        if (result.ok) navigate("/expenses/transactions");
        else setErrors(result.errors);
    };

    const noun = isPayback ? "Payback" : TYPE_LABELS[type];
    const title = isEdit ? `Edit ${noun}` : isPayback ? "Record a payback" : `Add ${noun}`;

    return (
        <div className="ex-page">
            <header className="ex-header">
                <div>
                    <button type="button" className="ex-back" onClick={() => navigate(-1)}>
                        <i className="bx bx-arrow-back"></i> Back
                    </button>
                    <h1 className="ex-title">{title}</h1>
                    <p className="ex-subtitle">
                        {isPayback
                            ? "A friend returned their share of a bill you paid"
                            : isEdit ? `Update ${noun.toLowerCase()} details` : `Record a new ${noun.toLowerCase()}`}
                    </p>
                </div>
            </header>

            {loadError && <p className="ex-errors" role="alert">{loadError}</p>}
            {!loadError && accounts === null && <FormSkeleton />}

            {/* Every transaction needs an account, so ask for one first */}
            {accounts !== null && accounts.length === 0 && (
                <div className="ex-card ex-empty">
                    <i className="bx bx-credit-card"></i>
                    <p className="ex-muted">Add a bank account, card or cash account before recording transactions.</p>
                    <Link className="ex-btn ex-btn--primary" to="/expenses/accounts">Add an account</Link>
                </div>
            )}

            {accounts !== null && accounts.length > 0 && (
                <form onSubmit={handleSubmit}>
                    <div className="ex-type-toggle ex-type-toggle--four" role="group" aria-label="Transaction type">
                        {(["EXPENSE", "INCOME", "TRANSFER", "PAYBACK"] as TransactionKind[]).map((t) => (
                            <button
                                key={t}
                                type="button"
                                className={type === t ? "is-active" : ""}
                                aria-pressed={type === t}
                                onClick={() => switchType(t)}
                            >
                                {TYPE_LABELS[t]}
                            </button>
                        ))}
                    </div>

                    {/* Recording a transfer as an expense would count the same money twice */}
                    <p className="ex-hint">
                        <i className="bx bx-info-circle" aria-hidden="true"></i>
                        {isPayback ? (
                            <span>
                                Money a friend sends you for a split bill. It goes into your account but isn't
                                counted as income, so your income stays real.
                            </span>
                        ) : isTransfer ? (
                            <span>
                                Money moving between your own accounts: paying a credit card bill, withdrawing cash,
                                topping up a wallet. Both balances update, and it isn't counted as income or spending.
                            </span>
                        ) : (
                            <span>
                                Paying a credit card bill or moving money between your own accounts?{" "}
                                <button type="button" className="ex-link ex-link--inline" onClick={() => switchType("TRANSFER")}>
                                    Record it as a transfer
                                </button>{" "}
                                so the spending isn't counted twice.
                            </span>
                        )}
                    </p>

                    <div className="ex-two-col">
                        {isPayback ? (
                        <section className="ex-card">
                            <h2 className="ex-card__title">Payback details</h2>
                            {owed === null && <p className="ex-muted">Loading what friends owe you…</p>}
                            {owed !== null && owed.length === 0 && (
                                <p className="ex-muted">
                                    Nobody owes you anything right now. Turn on "Split this bill" when you add an
                                    expense you paid for others.
                                </p>
                            )}
                            {owed !== null && owed.length > 0 && (
                                <fieldset className="ex-field ex-fieldset">
                                    <legend>Who paid you back <span className="ex-required">*</span></legend>
                                    <div className="ex-debt-list">
                                        {owed.map((item) => (
                                            <label key={item.debtId} className={`ex-debt${item.debtId === debtId ? " is-picked" : ""}`}>
                                                <input
                                                    type="radio"
                                                    name="debt"
                                                    value={item.debtId}
                                                    checked={item.debtId === debtId}
                                                    onChange={() => pickDebt(item)}
                                                />
                                                <span className="ex-debt__who">
                                                    <strong>{debtLabel(item.name)}</strong>
                                                    <small>{item.merchant} · {formatDate(item.transactionDate)}</small>
                                                </span>
                                                <span className="ex-debt__amount">{formatInr(item.remaining)}</span>
                                            </label>
                                        ))}
                                    </div>
                                </fieldset>
                            )}

                            <label className="ex-field">
                                <span>Amount received <span className="ex-required">*</span></span>
                                <div className="ex-money">
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        min="0.01"
                                        step="0.01"
                                        max={debt ? Number(debt.remaining) : undefined}
                                        placeholder="0.00"
                                        value={amount}
                                        onChange={(e) => setAmount(e.target.value)}
                                        required
                                    />
                                    <span>INR</span>
                                </div>
                                {debt && amountNum > 0 && (
                                    <small className="ex-field__hint">
                                        {paybackLeft > 0
                                            ? `Part payment: ${debtLabel(debt.name)} will still owe ${formatInr(paybackLeft)}.`
                                            : `Pays off ${debtLabel(debt.name)}'s share in full.`}
                                    </small>
                                )}
                            </label>

                            <label className="ex-field">
                                <span>Notes (optional)</span>
                                <textarea
                                    maxLength={500}
                                    placeholder="e.g. Sent on GPay"
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                />
                            </label>
                        </section>
                        ) : (
                        <section className="ex-card">
                            <h2 className="ex-card__title">{noun} details</h2>

                            <label className="ex-field">
                                <span>{showSplit ? "Amount you paid" : "Amount"} <span className="ex-required">*</span></span>
                                <div className="ex-money">
                                    <input
                                        type="number"
                                        inputMode="decimal"
                                        min="0.01"
                                        step="0.01"
                                        placeholder="0.00"
                                        value={amount}
                                        onChange={(e) => setAmount(e.target.value)}
                                        required
                                    />
                                    <span>INR</span>
                                </div>
                            </label>

                            {!isTransfer && (
                                <label className="ex-field">
                                    <span>Category <span className="ex-required">*</span></span>
                                    <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
                                        {categories.map((c) => (
                                            <option key={c.categoryId} value={c.categoryId}>{c.name}</option>
                                        ))}
                                    </select>
                                    <Link className="ex-field__link" to="/expenses/categories">Manage categories</Link>
                                </label>
                            )}

                            <label className="ex-field">
                                <span>{type === "EXPENSE" ? "Merchant / Description" : type === "INCOME" ? "Source / Description" : "Description"} <span className="ex-required">*</span></span>
                                <input
                                    type="text"
                                    maxLength={100}
                                    placeholder={type === "EXPENSE" ? "e.g. Swiggy" : type === "INCOME" ? "e.g. Acme Corp salary" : "e.g. ICICI card bill"}
                                    value={merchant}
                                    onChange={(e) => setMerchant(e.target.value)}
                                    required
                                />
                            </label>

                            <label className="ex-field">
                                <span>Notes (optional)</span>
                                <textarea
                                    maxLength={500}
                                    placeholder={type === "EXPENSE" ? "e.g. Lunch with team" : type === "INCOME" ? "e.g. November salary" : "e.g. October statement"}
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                />
                            </label>

                            {isExpense && (
                                <div className={`ex-split${split ? " is-on" : ""}`}>
                                    <div className="ex-split__head">
                                        <div>
                                            <span id="ex-split-label" className="ex-split__title">Split this bill</span>
                                            <small>You paid for others too. Only your share counts as spending.</small>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            className="ex-switch"
                                            aria-checked={split}
                                            aria-labelledby="ex-split-label"
                                            onClick={() => setSplit(!split)}
                                        >
                                            <span></span>
                                        </button>
                                    </div>

                                    {split && (
                                        <div className="ex-split__body">
                                            <div className="ex-split__row">
                                                <div className="ex-field">
                                                    <span id="ex-people-label">People, including you</span>
                                                    <div className="ex-stepper" role="group" aria-labelledby="ex-people-label">
                                                        <button
                                                            type="button"
                                                            aria-label="One fewer person"
                                                            disabled={people <= Math.max(2, names.length + 1)}
                                                            onClick={() => setPeople(people - 1)}
                                                        >
                                                            <i className="bx bx-minus" aria-hidden="true"></i>
                                                        </button>
                                                        <output aria-live="polite">{people}</output>
                                                        <button
                                                            type="button"
                                                            aria-label="One more person"
                                                            disabled={people >= 50}
                                                            onClick={() => setPeople(people + 1)}
                                                        >
                                                            <i className="bx bx-plus" aria-hidden="true"></i>
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="ex-field">
                                                    <span id="ex-mode-label">How to split</span>
                                                    <div className="ex-type-toggle ex-type-toggle--compact" role="group" aria-labelledby="ex-mode-label">
                                                        <button
                                                            type="button"
                                                            className={equal ? "is-active" : ""}
                                                            aria-pressed={equal}
                                                            onClick={() => setEqual(true)}
                                                        >
                                                            Equally
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={!equal ? "is-active" : ""}
                                                            aria-pressed={!equal}
                                                            onClick={() => {
                                                                if (equal) setCustomShare(String(myShare || ""));
                                                                setEqual(false);
                                                            }}
                                                        >
                                                            My share only
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>

                                            <label className="ex-field">
                                                <span>Your share</span>
                                                <div className="ex-money ex-money--narrow">
                                                    <input
                                                        type="number"
                                                        inputMode="decimal"
                                                        min="0"
                                                        step="0.01"
                                                        value={equal ? String(myShare) : customShare}
                                                        readOnly={equal}
                                                        aria-invalid={shareTooBig}
                                                        onChange={(e) => setCustomShare(e.target.value)}
                                                    />
                                                    <span>INR</span>
                                                </div>
                                                <small className="ex-field__hint">
                                                    {equal
                                                        ? `${formatInr(amountNum)} ÷ ${people} people. Pick "My share only" for an uneven split.`
                                                        : "Type what you actually had, e.g. just a coffee."}
                                                </small>
                                            </label>

                                            <div className="ex-field">
                                                <span id="ex-names-label">Who owes you (optional)</span>
                                                <div className="ex-chips" role="group" aria-labelledby="ex-names-label">
                                                    {names.map((n) => (
                                                        <span key={n} className="ex-chip">
                                                            {n}
                                                            <button
                                                                type="button"
                                                                aria-label={`Remove ${n}`}
                                                                onClick={() => setNames(names.filter((x) => x !== n))}
                                                            >
                                                                <i className="bx bx-x" aria-hidden="true"></i>
                                                            </button>
                                                        </span>
                                                    ))}
                                                    <input
                                                        type="text"
                                                        maxLength={60}
                                                        aria-label="Friend's name"
                                                        placeholder="Add a name"
                                                        value={nameDraft}
                                                        onChange={(e) => setNameDraft(e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === "Enter") {
                                                                e.preventDefault();
                                                                addName();
                                                            }
                                                        }}
                                                    />
                                                    <button type="button" className="ex-btn ex-btn--secondary ex-btn--small" onClick={addName}>
                                                        Add
                                                    </button>
                                                </div>
                                                <small className="ex-field__hint">
                                                    Names let Evolyn show who still owes you. Leave it empty to track just the total.
                                                </small>
                                            </div>

                                            <dl className="ex-split__summary" aria-live="polite">
                                                <dt>Leaves your account</dt>
                                                <dd>{formatInr(amountNum)}</dd>
                                                <dt>Counts as spending</dt>
                                                <dd>{formatInr(myShare)}</dd>
                                                <dt>Owed to you</dt>
                                                <dd className="is-owed">{formatInr(owedToYou)}</dd>
                                            </dl>
                                            {shareTooBig && (
                                                <p className="ex-errors" role="alert">Your share must be less than the amount you paid.</p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </section>
                        )}

                        <section className="ex-card">
                            <h2 className="ex-card__title">Payment details</h2>

                            <label className="ex-field">
                                <span>{isTransfer ? "From account" : isPayback ? "Into account" : "Account"} <span className="ex-required">*</span></span>
                                <select value={accountId} onChange={(e) => changeAccount(e.target.value)} required>
                                    {accounts.map((a) => (
                                        <option key={a.accountId} value={a.accountId}>{accountLabel(a.name, a.last4)}</option>
                                    ))}
                                </select>
                            </label>

                            {isTransfer && (
                                <label className="ex-field">
                                    <span>To account <span className="ex-required">*</span></span>
                                    {accounts.length < 2 ? (
                                        <p className="ex-errors">
                                            A transfer needs two accounts. <Link to="/expenses/accounts">Add another account</Link>.
                                        </p>
                                    ) : (
                                        <select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                                            {accounts
                                                .filter((a) => a.accountId !== accountId)
                                                .map((a) => (
                                                    <option key={a.accountId} value={a.accountId}>{accountLabel(a.name, a.last4)}</option>
                                                ))}
                                        </select>
                                    )}
                                </label>
                            )}

                            <label className="ex-field">
                                <span>Payment method <span className="ex-required">*</span></span>
                                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
                                    {PAYMENT_METHODS.map((m) => (
                                        <option key={m.value} value={m.value}>{m.label}</option>
                                    ))}
                                </select>
                            </label>

                            <label className="ex-field">
                                <span>Date <span className="ex-required">*</span></span>
                                <input
                                    type="date"
                                    value={transactionDate}
                                    max={todayLocal()}
                                    onChange={(e) => setTransactionDate(e.target.value)}
                                    required
                                />
                            </label>

                            {errors.length > 0 && (
                                <ul className="ex-errors" role="alert">
                                    {errors.map((err) => <li key={err}>{err}</li>)}
                                </ul>
                            )}

                            <div className="ex-form-actions">
                                <button type="button" className="ex-btn ex-btn--secondary" onClick={() => navigate(-1)}>
                                    Cancel
                                </button>
                                {isEdit && (
                                    <button type="button" className="ex-btn ex-btn--danger" onClick={handleDelete}>
                                        Delete
                                    </button>
                                )}
                                <button type="submit" className="ex-btn ex-btn--primary" disabled={saving || (isPayback && !debt)}>
                                    {saving ? "Saving…" : isEdit ? `Update ${noun}` : `Save ${noun}`}
                                </button>
                            </div>
                        </section>
                    </div>
                </form>
            )}
        </div>
    );
};

export default TransactionForm;

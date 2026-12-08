import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getOwed } from "../../../API/Expenses/Transactions/api";
import { Owed, debtLabel } from "../../../API/Expenses/Transactions/types";
import { formatDate, formatInr } from "../utils";

/**
 * What friends still owe you for split bills you paid. Like the balances, it's
 * "right now", not tied to the dashboard's period. Hidden when nobody owes anything.
 */
const OwedCard = ({ userId }: { userId: string }) => {
    const [owed, setOwed] = useState<Owed | null>(null);

    useEffect(() => {
        if (!userId) return;
        getOwed(userId).then((r) => setOwed(r.ok && r.data ? r.data : null));
    }, [userId]);

    if (!owed || owed.items.length === 0) return null;

    return (
        <section className="ex-card ex-owed" aria-labelledby="ex-owed-title">
            <div className="ex-owed__head">
                <div>
                    <h2 className="ex-card__title" id="ex-owed-title">Owed to you</h2>
                    <p className="ex-card__sub">
                        Friends' share of bills you paid · {owed.bills} bill{owed.bills === 1 ? "" : "s"}
                    </p>
                </div>
                <span className="ex-owed__total">{formatInr(owed.total)}</span>
            </div>
            <ul className="ex-owed-list">
                {owed.items.map((i) => (
                    <li key={i.debtId}>
                        <div>
                            <span className="ex-owed-list__name">{debtLabel(i.name)}</span>
                            <small>
                                <Link to={`/expenses/transactions/${i.transactionId}`}>{i.merchant}</Link> · {formatDate(i.transactionDate)}
                                {Number(i.paid) > 0 ? ` · paid ${formatInr(i.paid)} of ${formatInr(i.amount)}` : ""}
                            </small>
                        </div>
                        <div className="ex-owed-list__end">
                            <strong>{formatInr(i.remaining)}</strong>
                            <Link className="ex-btn ex-btn--secondary ex-btn--small" to={`/expenses/transactions/new?debt=${i.debtId}`}>
                                Paid back
                            </Link>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
};

export default OwedCard;

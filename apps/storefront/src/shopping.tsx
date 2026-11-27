import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Minus, Plus, Trash2, CheckCircle2 } from "lucide-react";
import {
  api,
  ApiError,
  rupiah,
  useAction,
  useLoad,
  type Cart,
  type Account,
  type Order,
  type Orders,
  type Checkout,
} from "./client";
import { Empty, Loading, Notice, Totals, Trail, useStore } from "./common";

export function Auth({ register = false }: { register?: boolean }) {
  const store = useStore(),
    loc = useLocation(),
    navigate = useNavigate(),
    action = useAction();
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const next =
    typeof loc.state?.next === "string" && /^\/(?!\/)/.test(loc.state.next)
      ? loc.state.next
      : "/";
  return (
    <section className="form-card narrow">
      <h1>{register ? "Create an account" : "Sign in"}</h1>
      <p>
        Use a fictional email ending in .test and a password used only for this
        lab.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(async () => {
            const account = await api<Account>(
              register ? "/auth/register" : "/auth/login",
              "POST",
              { email, password },
            );
            store.setUser(account);
            navigate(next, { replace: true });
          });
        }}
      >
        <label>
          Synthetic email
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Lab password
          <input
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete={register ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <Notice error={action.error} />
        <button disabled={action.busy} className="button primary">
          {register ? "Create account" : "Sign in"}
        </button>
      </form>
      <Link
        className="text"
        state={{ next }}
        to={register ? "/login" : "/register"}
      >
        {register
          ? "Already registered? Sign in"
          : "Create a synthetic account"}
      </Link>
    </section>
  );
}
export function CartPage() {
  const { user, cart, setCart, cartError, reloadCart } = useStore(),
    action = useAction(),
    [code, setCode] = useState("");
  const change = (path: string, method: string, body?: unknown) =>
    action.run(async () => {
      setCart(await api<Cart>(path, method, body));
    });
  if (!cart)
    return cartError ? (
      <Notice error={cartError} retry={reloadCart} />
    ) : (
      <Loading name="cart" />
    );
  const stockIssue = cart.items.some((i) => i.stock < i.quantity);
  return (
    <>
      <Trail current="Shopping cart" />
      <h1>Shopping cart</h1>
      {!cart.items.length ? (
        <Empty title="Your cart is empty" />
      ) : (
        <div className="columns">
          <section aria-label="Cart items" className="panel">
            <Notice error={action.error} />
            {cart.items.map((i) => (
              <article className="line" key={i.productId}>
                <img src={"/art/" + i.art + ".svg"} alt="" />
                <div className="line-main">
                  <Link to={"/products/" + i.productId}>
                    <strong>{i.name}</strong>
                  </Link>
                  <small>{rupiah(i.price)} each</small>
                  <div className="stepper">
                    <button
                      aria-label={"Decrease " + i.name + " quantity"}
                      disabled={action.busy || i.quantity <= 1 || i.stock === 0}
                      onClick={() =>
                        change("/cart/items/" + i.productId, "PATCH", {
                          quantity: Math.min(i.quantity - 1, i.stock),
                        })
                      }
                    >
                      <Minus size={14} />
                    </button>
                    <output aria-label={i.name + " quantity"}>
                      {i.quantity}
                    </output>
                    <button
                      aria-label={"Increase " + i.name + " quantity"}
                      disabled={
                        action.busy || i.quantity >= Math.min(10, i.stock)
                      }
                      onClick={() =>
                        change("/cart/items/" + i.productId, "PATCH", {
                          quantity: i.quantity + 1,
                        })
                      }
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
                <div className="line-end">
                  <strong>{rupiah(i.quantity * i.price)}</strong>
                  <button
                    className="icon"
                    aria-label={"Remove " + i.name}
                    disabled={action.busy}
                    onClick={() =>
                      change("/cart/items/" + i.productId, "DELETE")
                    }
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </article>
            ))}
            <form
              className="coupon-form"
              onSubmit={(e) => {
                e.preventDefault();
                void change("/cart/coupon", "PUT", { code });
              }}
            >
              <label>
                Discount code
                <input
                  value={code}
                  maxLength={32}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  placeholder="e.g. DESK10"
                />
              </label>
              <button className="button secondary" disabled={action.busy}>
                Apply code
              </button>
            </form>
            {cart.coupon && (
              <p>
                Applied code <strong>{cart.coupon}</strong>{" "}
                <button
                  className="text"
                  disabled={action.busy}
                  onClick={() => change("/cart/coupon", "DELETE")}
                >
                  Remove code
                </button>
              </p>
            )}
          </section>
          <aside className="panel summary">
            <h2>Order summary</h2>
            <Totals value={cart} />
            <Notice error={cart.couponIssue || undefined} />
            {stockIssue && (
              <Notice error="Inventory changed. Reduce or remove unavailable items." />
            )}
            {user?.role === "admin" && (
              <p>Use a customer account to check out.</p>
            )}
            {user?.role === "customer" && !cart.couponIssue && !stockIssue && (
              <Link className="button primary" to="/checkout">
                Continue to checkout
              </Link>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
type Pending = { key: string; body: Checkout };
function recover(key: string): Pending | null {
  const stored = sessionStorage.getItem(key);
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored);
    return parsed?.key && parsed?.body?.delivery ? parsed : null;
  } catch {
    return null;
  }
}
export function CheckoutPage() {
  const { user, cart, cartError, reloadCart } = useStore(),
    nav = useNavigate(),
    action = useAction();
  const storageKey = "cf-attempt-" + user?.id,
    [pending, setPending] = useState<Pending | null>(() => recover(storageKey));
  const [delivery, setDelivery] = useState({
      recipient: "",
      address: "",
      city: "",
    }),
    [payment, setPayment] = useState<"success" | "decline">("success");
  const [review, setReview] = useState<Checkout | null>(null);
  async function submit(attempt: Pending) {
    sessionStorage.setItem(storageKey, JSON.stringify(attempt));
    setPending(attempt);
    await action.run(async () => {
      try {
        const order = await api<Order>("/checkout", "POST", attempt.body, {
          "Idempotency-Key": attempt.key,
        });
        sessionStorage.removeItem(storageKey);
        setPending(null);
        reloadCart();
        nav("/orders/" + order.id, {
          replace: true,
          state: { confirmed: true },
        });
      } catch (e) {
        if (e instanceof ApiError && e.status < 500) {
          sessionStorage.removeItem(storageKey);
          setPending(null);
          setReview(null);
          reloadCart();
        }
        throw e;
      }
    });
  }
  if (pending)
    return (
      <section className="form-card narrow">
        <h1>Confirm checkout status</h1>
        <p>
          Retrieve the outcome of your submitted checkout using the original
          request.
        </p>
        <Notice error={action.error} />
        <button
          className="button primary"
          disabled={action.busy}
          onClick={() => submit(pending)}
        >
          {action.busy ? "Submitting…" : "Retry submitted checkout"}
        </button>
      </section>
    );
  if (!cart)
    return cartError ? (
      <Notice error={cartError} retry={reloadCart} />
    ) : (
      <Loading name="checkout" />
    );
  if (!cart.items.length) return <Empty title="Your cart is empty" />;
  return (
    <>
      <Trail current="Checkout" />
      <h1>{review ? "Review your order" : "Checkout"}</h1>
      <div className="columns">
        <section className="panel">
          <Notice error={action.error} />
          {review ? (
            <>
              <h2>Delivery information</h2>
              <p>
                {delivery.recipient}
                <br />
                {delivery.address}
                <br />
                {delivery.city}
              </p>
              <p>
                Simulated payment outcome <strong>{payment}</strong>
              </p>
              <button className="text" onClick={() => setReview(null)}>
                Edit delivery or payment
              </button>
              <button
                className="button primary block"
                disabled={action.busy}
                onClick={() =>
                  submit({ key: crypto.randomUUID(), body: review })
                }
              >
                Place simulated order
              </button>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setReview({ delivery, payment, quote: cart.quote });
              }}
            >
              <h2>Delivery information</h2>
              <p>
                Enter fictional details only. No delivery or charge will occur.
              </p>
              {(
                [
                  ["recipient", "Recipient name", 2, 80],
                  ["address", "Street address", 5, 180],
                  ["city", "City", 2, 80],
                ] as const
              ).map(([key, label, min, max]) => (
                <label key={key}>
                  {label}
                  <input
                    required
                    autoComplete="off"
                    minLength={min}
                    maxLength={max}
                    value={delivery[key]}
                    onChange={(e) =>
                      setDelivery({ ...delivery, [key]: e.target.value })
                    }
                  />
                </label>
              ))}
              <label>
                Simulated payment
                <select
                  aria-label="Simulated payment"
                  value={payment}
                  onChange={(e) => setPayment(e.target.value as typeof payment)}
                >
                  <option value="success">Approve payment</option>
                  <option value="decline">Decline payment</option>
                </select>
              </label>
              <button disabled={!!cart.couponIssue} className="button primary">
                Review order
              </button>
            </form>
          )}
        </section>
        <aside className="panel summary">
          <h2>Order summary</h2>
          {cart.items.map((i) => (
            <p key={i.productId}>
              {i.quantity} × {i.name}
            </p>
          ))}
          <Totals value={cart} />
          <Notice error={cart.couponIssue || undefined} />
          <Link className="text" to="/cart">
            Edit cart
          </Link>
        </aside>
      </div>
    </>
  );
}
export function OrderList({ admin = false }: { admin?: boolean }) {
  const [page, setPage] = useState(1),
    { data, error, retry } = useLoad<Orders>(
      (admin ? "/admin/orders" : "/orders") + "?page=" + page,
    );
  return (
    <>
      <h1>{admin ? "Order records" : "Order history"}</h1>
      {admin && (
        <Link className="text" to="/admin">
          Manage inventory
        </Link>
      )}
      <Notice error={error} retry={retry} />
      {!data && !error && <Loading name="orders" />}
      {data && !data.items.length && <Empty title="No orders yet" />}
      {data?.items.map((o) => (
        <article className="panel history" key={o.id}>
          <div>
            <small>{new Date(o.createdAt).toLocaleString()}</small>
            <h2>
              {admin ? (
                "Order " + o.id.slice(0, 8)
              ) : (
                <Link to={"/orders/" + o.id}>Order {o.id.slice(0, 8)}</Link>
              )}
            </h2>
            <p>{o.items.map((i) => i.quantity + " × " + i.name).join(", ")}</p>
            {admin && (
              <p>
                {o.delivery.recipient} · {o.delivery.city}
              </p>
            )}
          </div>
          <strong>{rupiah(o.total)}</strong>
        </article>
      ))}
      {data && data.pagination.pages > 1 && (
        <nav className="pager" aria-label="Order pages">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          {page} / {data.pagination.pages}
          <button
            disabled={page >= data.pagination.pages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </>
  );
}
export function OrderDetail() {
  const { id } = useParams(),
    loc = useLocation(),
    { data: o, error, retry } = useLoad<Order>("/orders/" + id);
  if (!o)
    return error ? (
      <Notice error={error} retry={retry} />
    ) : (
      <Loading name="order" />
    );
  return (
    <section className="panel receipt">
      <CheckCircle2 aria-hidden="true" size={36} />
      <h1>{loc.state?.confirmed ? "Order confirmed" : "Order details"}</h1>
      <p className="break">Order {o.id}</p>
      <p>
        {o.delivery.recipient} · {o.delivery.address} · {o.delivery.city}
      </p>
      {o.items.map((i) => (
        <div className="receipt-row" key={i.productId}>
          <span>
            {i.quantity} × {i.name}
          </span>
          <strong>{rupiah(i.price * i.quantity)}</strong>
        </div>
      ))}
      <Totals value={o} />
      <Link className="text" to="/orders">
        View order history
      </Link>
    </section>
  );
}

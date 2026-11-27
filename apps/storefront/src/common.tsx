import { createContext, useContext } from "react";
import { Link } from "react-router-dom";
import { type Account, type Cart, rupiah } from "./client";
export const Store = createContext<{
  user: Account | null;
  setUser: (u: Account | null) => void;
  cart: Cart | undefined;
  setCart: (c: Cart) => void;
  reloadCart: () => void;
  cartError: string;
}>({
  user: null,
  setUser: () => {},
  cart: undefined,
  setCart: () => {},
  reloadCart: () => {},
  cartError: "",
});
export const useStore = () => useContext(Store);
export function Notice({
  error,
  retry,
}: {
  error?: string;
  retry?: () => void;
}) {
  if (!error) return null;
  return (
    <div className="notice" role="alert">
      {error}{" "}
      {retry && (
        <button className="text" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}
export function Loading({ name = "products" }: { name?: string }) {
  return (
    <p className="loading" role="status">
      Loading {name}…
    </p>
  );
}
export function Stock({ stock }: { stock: number }) {
  return (
    <span
      className={"stock " + (stock === 0 ? "out" : stock <= 3 ? "low" : "")}
    >
      <i aria-hidden="true" />
      {stock === 0
        ? "Out of stock"
        : stock <= 3
          ? "Only " + stock + " left"
          : "In stock"}
    </span>
  );
}
export function Totals({
  value,
}: {
  value: Pick<Cart, "subtotal" | "discount" | "shipping" | "total">;
}) {
  return (
    <dl className="totals">
      {(
        [
          ["Subtotal", value.subtotal],
          ["Discount", -value.discount],
          ["Shipping", value.shipping],
          ["Total", value.total],
        ] as const
      ).map(([label, amount]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {label === "Shipping" && amount === 0 ? "Free" : rupiah(amount)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function Trail({ current }: { current: string }) {
  return (
    <nav aria-label="Breadcrumb" className="trail">
      <Link to="/">Store</Link>
      <span>/</span>
      {current}
    </nav>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
      <Link className="button secondary" to="/shop">
        Browse products
      </Link>
    </div>
  );
}

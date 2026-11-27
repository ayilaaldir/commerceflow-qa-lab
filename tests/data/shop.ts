import { randomUUID, randomBytes } from "node:crypto";
export const headphones = {
  id: 1,
  name: "Arc Wireless Headphones",
  price: 425000,
};
export const notebook = { id: 8, name: "Field Notebook", price: 75000 };
export const delivery = {
  recipient: "Test Shopper",
  address: "10 Example Lane",
  city: "Demo City",
};
export function newCustomer() {
  return {
    email: randomUUID() + "@buyer.test",
    password: randomBytes(16).toString("hex"),
  };
}
export function checkoutInput(
  quote: string,
  payment: "success" | "decline" = "success",
) {
  return { quote, payment, delivery };
}

import HomePage from "./HomePage";

export { metadata } from "./HomePage";
export const revalidate = 3600;

export default function Home() {
  return <HomePage />;
}

import HomePage from "@/app/HomePage";

export { metadata } from "@/app/HomePage";

/** 仅带 pageNum 的首页请求需要动态读取查询参数。 */
export default async function PagedHome({
  searchParams,
}: {
  searchParams: Promise<{ pageNum?: string }>;
}) {
  const { pageNum } = await searchParams;
  return <HomePage pageNum={parseInt(pageNum || "1", 10)} />;
}

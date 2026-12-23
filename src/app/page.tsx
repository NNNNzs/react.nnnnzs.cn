import HomePage from "./HomePage";

export { metadata } from "./HomePage";
export const revalidate = 3600;

interface HomePageProps {
  searchParams: Promise<{
    pageNum?: string | string[];
  }>;
}

export default async function Home({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const rawPageNum = Array.isArray(params.pageNum) ? params.pageNum[0] : params.pageNum;
  const parsedPageNum = Number(rawPageNum);
  const pageNum = Number.isSafeInteger(parsedPageNum) && parsedPageNum > 0
    ? parsedPageNum
    : 1;

  return <HomePage pageNum={pageNum} />;
}

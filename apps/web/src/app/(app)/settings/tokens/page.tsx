import { redirect } from "next/navigation";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Tokens moved into Settings → Connected apps. Old links keep working. */
export default async function TokensPage({ searchParams }: { searchParams: SearchParams }) {
  redirect((await searchParams).all === "1" ? "/settings/connect?all=1" : "/settings/connect");
}

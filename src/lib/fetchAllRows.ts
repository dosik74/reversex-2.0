/**
 * PostgREST (Supabase) caps a single response at 1000 rows by default,
 * even without an explicit .limit() — collections larger than that get
 * silently truncated. Load page-by-page with .range() until every row
 * is fetched. Callers must apply a stable .order() (e.g. updated_at + id)
 * so pages don't overlap or skip rows between requests.
 */
export const FETCH_PAGE_SIZE = 1000;

export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += FETCH_PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + FETCH_PAGE_SIZE - 1);
    if (error) throw error;
    if (!data?.length) break;
    all.push(...data);
    if (data.length < FETCH_PAGE_SIZE) break;
  }
  return all;
}

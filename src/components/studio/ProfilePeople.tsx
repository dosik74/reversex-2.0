import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import supabase from "@/lib/supabase";

const titles = { followers: "Подписчики", following: "Подписки", friends: "Друзья" };
export type PeopleList = keyof typeof titles;
const limit = 40;

async function loadPeople(id: string, list: PeopleList, offset: number) {
  const end = offset + limit - 1;
  let ids: string[];
  if (list === "friends") {
    const { data, error } = await supabase.from("friendships")
      .select("requester_id,addressee_id").eq("status", "accepted")
      .or(`requester_id.eq.${id},addressee_id.eq.${id}`).order("id").range(offset, end);
    if (error) throw error;
    ids = data.map(row => row.requester_id === id ? row.addressee_id : row.requester_id);
  } else {
    const incoming = list === "followers";
    const { data, error } = await supabase.from("follows").select("following_id,follower_id")
      .eq(incoming ? "following_id" : "follower_id", id)
      .order(incoming ? "follower_id" : "following_id").range(offset, end);
    if (error) throw error;
    ids = data.map(row => incoming ? row.follower_id : row.following_id);
  }
  if (!ids.length) return { people: [], next: undefined };
  const { data, error } = await supabase.from("profiles")
    .select("id,username,display_name,avatar_url").in("id", ids);
  if (error) throw error;
  return { people: data, next: ids.length === limit ? offset + limit : undefined };
}

export function ProfilePeople({ id, list, close }: { id: string; list: PeopleList; close: () => void }) {
  const query = useInfiniteQuery({
    queryKey: ["profile-people", id, list],
    initialPageParam: 0,
    queryFn: ({pageParam}) => loadPeople(id, list, pageParam),
    getNextPageParam: page => page.next,
    retry: false,
    gcTime: 0,
  });
  const people = query.data?.pages.flatMap(page => page.people) ?? [];
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent aria-describedby={undefined} className="max-w-md max-h-[80dvh] overflow-y-auto bg-white text-black">
      <DialogHeader><DialogTitle className="text-2xl font-black">{titles[list]}</DialogTitle></DialogHeader>
      {query.isPending && <p>Загрузка…</p>}
      {query.isSuccess && !people.length && <p>Список пока пуст</p>}
      {people.map(person => <Link key={person.id} to={"/profile/" + person.id} onClick={close}
        className="flex items-center gap-3 rounded-lg p-2 hover:bg-neutral-100 focus-visible:bg-neutral-100">
        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-black text-white">
          {person.avatar_url ? <img className="h-full w-full object-cover" src={person.avatar_url} alt=""/> :
            (person.display_name || person.username || "?").charAt(0)}
        </span>
        <span className="truncate"><b>{person.display_name || person.username || "Пользователь"}</b>
          {person.username && <small className="block text-neutral-600">@{person.username}</small>}
        </span>
      </Link>)}
      {query.isError && <p role="alert">Не удалось загрузить список</p>}
      {(query.hasNextPage || query.isError) && <button disabled={query.isFetching}
        className="rounded-full bg-black py-3 font-bold text-white"
        onClick={() => query.data ? query.fetchNextPage() : query.refetch()}>
        {query.isFetching ? "Загрузка…" : query.isError ? "Повторить" : "Показать ещё"}
      </button>}
    </DialogContent>
  </Dialog>;
}

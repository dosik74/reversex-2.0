export default function RouteLoader() {
  return (
    <div role="status" aria-label="Загрузка" className="grid min-h-[40vh] place-items-center">
      <span className="size-7 rounded-full border-2 border-current border-r-transparent opacity-60 motion-safe:animate-spin" />
    </div>
  );
}

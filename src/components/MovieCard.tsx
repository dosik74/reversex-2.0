import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { useIMDbRating } from "@/hooks/useIMDbRating";
import ContentActionsButton from "@/components/ContentActionsButton";
import PosterImage from "@/components/PosterImage";
import PosterStatus, { posterStatusRing } from "@/components/PosterStatus";
import { useBookmarks } from "@/context/BookmarkContext";

interface Movie {
  id: number;
  title: string;
  year: string;
  rating: number;
  poster: string;
  russian?: string;
  description?: string;
}

const MovieCard = ({ movie }: { movie: Movie }) => {
  const { getBookmark } = useBookmarks();
  const bookmark = getBookmark('movie', String(movie.id));
  const { rating: imdbRating, loading: imdbLoading } = useIMDbRating({
    tmdbId: movie.id,
    mediaType: 'movie'
  });

  const posterUrl = useMemo(() => {
    if (!movie.poster) return null;
    return movie.poster.replace('/w500/', '/w342/');
  }, [movie.poster]);

  return (
    <Link to={`/movie/${movie.id}`}>
      <Card className="overflow-hidden hover-lift cursor-pointer group relative">
        <div className={`aspect-[2/3] relative overflow-hidden bg-zinc-950 ${posterStatusRing(bookmark)}`}>
          <PosterImage
            src={posterUrl}
            alt={movie.title}
            mediaType="movie"
            mediaId={movie.id}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          {/* чуть ниже, чтобы не перекрывать бейдж # ранга в сетке */}
          <PosterStatus bookmark={bookmark} badgeTopClass="top-9" />
          {(() => {
            const r = Number(movie.rating);
            const color = r >= 7 ? 'bg-green-500' : r >= 5 ? 'bg-yellow-500' : 'bg-red-500';
            return (
              <span className={`absolute bottom-2 right-2 z-10 ${color} text-black text-sm font-bold px-2 py-0.5 rounded-md shadow-lg group-hover:opacity-0 transition-opacity`}>
                {r.toFixed(1)}
              </span>
            );
          })()}
          <div className="absolute top-2 right-2 z-10 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity duration-200">
            <ContentActionsButton
              contentId={movie.id.toString()}
              contentType="movie"
              top50MediaType="movie"
              title={movie.title}
              posterUrl={posterUrl}
              externalRating={movie.rating}
              releaseYear={movie.year}
              synopsis={movie.description}
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/0 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          <div className="absolute bottom-0 left-0 right-0 p-3 transform translate-y-full group-hover:translate-y-0 transition-transform duration-300">
            <div className="flex items-center gap-2 text-yellow-400 mb-1">
              <span className="text-sm font-semibold">{Number(movie.rating).toFixed(1)}</span>
              {imdbRating && imdbRating.imdbRating !== null && (
                <div className="flex items-center gap-1 text-yellow-300">
                  <span className="text-xs font-bold">|</span>
                  <span className="text-xs font-bold">IMDb</span>
                  <span className="text-sm font-semibold">{imdbRating.imdbRating.toFixed(1)}</span>
                </div>
              )}
            </div>
            <h3 className="font-script text-base font-semibold text-white line-clamp-2">{movie.title}</h3>
            <p className="text-xs text-white/70">{movie.year}</p>
          </div>
        </div>
      </Card>
    </Link>
  );
};

export default MovieCard;

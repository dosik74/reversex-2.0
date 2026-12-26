import { Score } from "@/components/ui/Score";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { useIMDbRating } from "@/hooks/useIMDbRating";
import ContentActionsButton from "@/components/ContentActionsButton";
import PosterImage from "@/components/PosterImage";
import PosterStatus, { posterStatusRing } from "@/components/PosterStatus";
import { useBookmarks } from "@/context/BookmarkContext";
import { seasonsWord } from "@/utils/mergedSeasons";

interface Series {
  id: number;
  title: string;
  year: string;
  rating: number;
  poster: string;
  description?: string;
}

const SeriesCard = ({ series, totalSeasons }: { series: Series; totalSeasons?: number }) => {
  const { getBookmark } = useBookmarks();
  const bookmark = getBookmark('series', String(series.id));
  const { rating: imdbRating, loading: imdbLoading } = useIMDbRating({
    tmdbId: series.id,
    mediaType: 'tv'
  });

  const posterUrl = useMemo(() => {
    if (!series.poster) return null;
    return series.poster.replace('/w500/', '/w342/');
  }, [series.poster]);

  return (
    <Link to={`/series/${series.id}`}>
      <Card className="rx-poster overflow-hidden hover-lift cursor-pointer group relative">
        <div className={`aspect-[2/3] relative overflow-hidden bg-zinc-950 ${posterStatusRing(bookmark)}`}>
          <PosterImage
            src={posterUrl}
            alt={series.title}
            mediaType="series"
            mediaId={series.id}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <PosterStatus bookmark={bookmark} unit="сез." />
          {!bookmark && totalSeasons && totalSeasons > 1 ? (
            <span className="absolute left-1.5 top-1.5 z-10 rounded-full border border-white/25 bg-black/70 px-1.5 py-[3px] text-[10px] font-bold leading-none text-white shadow-md backdrop-blur-md">
              {seasonsWord(totalSeasons)}
            </span>
          ) : null}
          <Score value={series.rating} source="TMDB" className="rx-poster-score absolute bottom-2 right-2 z-10 group-hover:opacity-0 transition-opacity"/>
          <div className="absolute top-2 right-2 z-10 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity duration-200">
            <ContentActionsButton
              contentId={series.id.toString()}
              contentType="series"
              top50MediaType="anime"
              title={series.title}
              posterUrl={posterUrl}
              externalRating={series.rating}
              releaseYear={series.year}
              synopsis={series.description}
              totalItems={totalSeasons}
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/0 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
          <div className="absolute bottom-0 left-0 right-0 p-3 transform translate-y-full group-hover:translate-y-0 transition-transform duration-300">
            <div className="flex items-center gap-2 text-white mb-1">
              <Score value={series.rating} source="TMDB" className="text-sm"/>
              {imdbRating && imdbRating.imdbRating !== null && (
                <div className="flex items-center gap-1 text-white/75">
                  <span className="text-xs font-bold">|</span>
                  <span className="text-xs font-bold">IMDb</span>
                  <span className="text-sm font-semibold">{imdbRating.imdbRating.toFixed(1)}</span>
                </div>
              )}
            </div>
            <h3 className="font-sans text-base font-bold text-white line-clamp-2">{series.title}</h3>
            <p className="text-xs text-white/70">{series.year}</p>
          </div>
        </div>
      </Card>
    </Link>
  );
};

export default SeriesCard;

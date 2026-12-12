import { Score } from "@/components/ui/Score";
import { OMDbRating } from '@/utils/omdbApi';

interface IMDbRatingDisplayProps {
  rating: OMDbRating | null;
  isLoading?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showVotes?: boolean;
}

export const IMDbRatingDisplay = ({ 
  rating, 
  isLoading = false, 
  size = 'md',
  showVotes = false
}: IMDbRatingDisplayProps) => {
  if (isLoading) {
    return (
      <div className={`animate-pulse bg-muted rounded ${
        size === 'sm' ? 'w-12 h-6' :
        size === 'md' ? 'w-16 h-8' :
        'w-20 h-10'
      }`} />
    );
  }

  if (!rating || rating.imdbRating === null) {
    return null;
  }

  const sizeClasses = {
    sm: 'text-xs font-bold',
    md: 'text-sm font-bold',
    lg: 'text-base font-bold'
  };

  const containerClasses = {
    sm: 'px-2 py-1',
    md: 'px-2.5 py-1.5',
    lg: 'px-3 py-2'
  };

  return (
    <div className={`flex items-center gap-1 bg-black/65 text-white backdrop-blur-md rounded-full ${containerClasses[size]}`}>
      <span className={`${sizeClasses[size]}`}>
        <Score value={rating.imdbRating} source="IMDb"/>
      </span>
      {showVotes && rating.imdbVotes && (
        <span className={`text-muted-foreground ${size === 'sm' ? 'text-xs' : size === 'md' ? 'text-xs' : 'text-sm'}`}>
          ({(rating.imdbVotes / 1000).toFixed(0)}k)
        </span>
      )}
    </div>
  );
};

export default IMDbRatingDisplay;

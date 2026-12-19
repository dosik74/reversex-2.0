// Loading a remote font stylesheet must not hold up the profile route.
const link = document.createElement("link");
link.rel = "stylesheet";
link.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;700;900&family=Unbounded:wght@400;700;900&family=Russo+One&family=Dela+Gothic+One&family=Rubik+Glitch&family=Rubik+Mono+One&family=Press+Start+2P&family=JetBrains+Mono:wght@400;700&family=Oswald:wght@400;700&family=Montserrat:wght@400;700;900&family=Playfair+Display:ital,wght@0,700;1,700&family=Caveat:wght@400;700&family=Comfortaa:wght@400;700&family=Marck+Script&family=Kelly+Slab&family=Alumni+Sans:wght@400;700&family=Poiret+One&family=Amatic+SC:wght@400;700&display=swap";
link.media = "print";
link.onload = () => { link.media = "all"; };
document.head.append(link);

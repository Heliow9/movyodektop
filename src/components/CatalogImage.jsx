import { useEffect, useState } from "react";
import { Box } from "@mui/material";
import { getCatalogImage } from "../utils/catalogImageCache";

export function useCatalogImage(restauranteId, src, fallback = "") {
  const [image, setImage] = useState(null);

  useEffect(() => {
    let active = true;
    let localUrl;
    getCatalogImage(restauranteId, src).then((blob) => {
      if (!active) return;
      if (blob) localUrl = URL.createObjectURL(blob);
      const usableSource = !/^https?:\/\//i.test(src || "") || navigator.onLine !== false;
      setImage({ src, restauranteId, url: localUrl || (usableSource && src) || fallback });
    });
    return () => {
      active = false;
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [restauranteId, src, fallback]);

  return image?.src === src && image?.restauranteId === restauranteId ? image.url : fallback;
}

export default function CatalogImage({ restauranteId, src, fallback, onError, ...props }) {
  const current = useCatalogImage(restauranteId, src, fallback);
  const [broken, setBroken] = useState(null);
  return (
    <Box
      {...props}
      component="img"
      src={(broken === current ? fallback : current) || undefined}
      onError={(event) => {
        setBroken(current);
        onError?.(event);
      }}
    />
  );
}

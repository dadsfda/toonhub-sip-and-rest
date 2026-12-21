import React, { useEffect, useState } from 'react';
import { getCharacterPoseSrc } from '../../shared/characters';
import { CharacterPose, CharacterProfile } from '../../shared/types';

interface PoseImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  character: CharacterProfile;
  pose: CharacterPose;
}

export const PoseImage: React.FC<PoseImageProps> = ({ character, pose, ...rest }) => {
  const preferred = getCharacterPoseSrc(character, pose);
  const [src, setSrc] = useState(preferred);

  useEffect(() => {
    setSrc(preferred);
  }, [preferred]);

  return (
    <img
      {...rest}
      src={src}
      alt={rest.alt ?? character.name}
      draggable={false}
      onError={() => {
        if (src !== character.src) {
          setSrc(character.src);
        }
      }}
    />
  );
};

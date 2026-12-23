import React from 'react';
import { ActionIcon, Switch } from '@mantine/core';
import { IconX, IconPlayerPlay, IconCrop } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import type { PostData, SetPostData } from '../../hooks/useMediaManager';

const MAX_IMAGES = 10;

interface RemoveButtonProps {
  onClick: () => void;
  label: string;
}

export interface MediaPreviewProps {
  postData: PostData;
  setPostData: SetPostData;
  onRemoveImage: (index: number) => void;
  onRemoveVideo: () => void;
  onEditImage: (index: number) => void;
  onImageDragStart: (e: React.DragEvent<HTMLDivElement>, index: number) => void;
  onImageDragOver: (e: React.DragEvent<HTMLDivElement>, index: number) => void;
  onImageDrop: (e: React.DragEvent<HTMLDivElement>, index: number) => void;
  onImageDragEnd: () => void;
  draggedImageIndex: number | null;
  hasInstagram: boolean;
  t: TFunction;
}

function RemoveButton({ onClick, label }: RemoveButtonProps): JSX.Element {
  return (
    <ActionIcon
      variant="filled"
      color="dark"
      size="sm"
      radius="xl"
      className="pc-thumb-action pc-thumb-remove"
      aria-label={label}
      onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <IconX size={12} stroke={2.5} />
    </ActionIcon>
  );
}

/**
 * Row of 88px thumbnails for attached images (drag to reorder, click to crop) or a video.
 */
export function MediaPreview({
  postData,
  setPostData,
  onRemoveImage,
  onRemoveVideo,
  onEditImage,
  onImageDragStart,
  onImageDragOver,
  onImageDrop,
  onImageDragEnd,
  draggedImageIndex,
  hasInstagram,
  t,
}: MediaPreviewProps): JSX.Element | null {
  if (postData.video) {
    return (
      <div className="pc-media">
        <div className="pc-media-row">
          <div className="pc-thumb">
            <video src={postData.video} className="pc-thumb-img" aria-label={t('postCreator.attachedVideo', { defaultValue: 'Attached video' })} />
            <span className="pc-thumb-play" aria-hidden="true"><IconPlayerPlay size={16} /></span>
            <RemoveButton onClick={onRemoveVideo} label={t('postCreator.removeVideo', { defaultValue: 'Remove video' })} />
          </div>
        </div>

        {hasInstagram && (
          <Switch
            size="sm"
            checked={postData.isReel}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              const isReel = e.currentTarget.checked;
              setPostData(prev => ({ ...prev, isReel }));
            }}
            label={t('postComposer.postAsReel', { defaultValue: 'Post as Instagram Reel' })}
          />
        )}
      </div>
    );
  }

  if (postData.images.length === 0) {
    // No media yet: the composer toolbar has the "Add media" button
    return null;
  }

  const count = postData.images.length;

  return (
    <div className="pc-media">
      <div className="pc-media-row">
        {postData.images.map((img, index) => (
          <div
            key={index}
            className="pc-thumb"
            draggable
            onDragStart={(e) => onImageDragStart(e, index)}
            onDragOver={(e) => onImageDragOver(e, index)}
            onDrop={(e) => onImageDrop(e, index)}
            onDragEnd={onImageDragEnd}
            style={{ opacity: draggedImageIndex === index ? 0.5 : 1 }}
          >
            <img
              src={img}
              alt={t('postCreator.attachedImage', { defaultValue: 'Attached image {{n}}', n: index + 1 })}
              className="pc-thumb-img"
              onClick={() => onEditImage(index)}
            />
            {count > 1 && <span className="pc-thumb-index" aria-hidden="true">{index + 1}</span>}
            <ActionIcon
              variant="filled"
              color="dark"
              size="sm"
              radius="xl"
              className="pc-thumb-action pc-thumb-crop"
              aria-label={t('postCreator.cropImage', { defaultValue: 'Crop image {{n}}', n: index + 1 })}
              onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                e.stopPropagation();
                onEditImage(index);
              }}
            >
              <IconCrop size={12} stroke={2.5} />
            </ActionIcon>
            <RemoveButton
              onClick={() => onRemoveImage(index)}
              label={t('postCreator.removeImage', { defaultValue: 'Remove image {{n}}', n: index + 1 })}
            />
          </div>
        ))}
      </div>
      <span className={count >= MAX_IMAGES ? 'pc-hint pc-hint-warning' : 'pc-hint'}>
        {count}/{MAX_IMAGES} {count === 1
          ? t('postCreator.photo', { defaultValue: 'photo' })
          : t('postCreator.photos', { defaultValue: 'photos' })}
        {count > 1 && ` · ${t('postCreator.dragToReorder', { defaultValue: 'drag to reorder' })}`}
      </span>
    </div>
  );
}

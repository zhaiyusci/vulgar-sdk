'use client';

import * as React from 'react';
import {EmbeddedTweet, TweetNotFound, TweetSkeleton, useTweet} from 'react-tweet';
import {UnavailableContent} from './unavailable-content';
import {isVideoUrl} from '@/video-media';

import type { TMediaEmbedElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { parseTwitterUrl } from '@platejs/media';
import { MediaEmbedPlugin, useMediaState } from '@platejs/media/react';
import { ResizableProvider, useResizableValue } from '@platejs/resizable';
import { PlateElement, withHOC } from 'platejs/react';

import { cn } from '@/lib/utils';

import { Caption, CaptionTextarea } from './caption';
import { MediaToolbar } from './media-toolbar';
import {
  mediaResizeHandleVariants,
  Resizable,
  ResizeHandle,
} from './resize-handle';

export const MediaEmbedElement = withHOC(
  ResizableProvider,
  function MediaEmbedElement(props: PlateElementProps<TMediaEmbedElement>) {
    const {
      align = 'center',
      embed,
      focused,
      isTweet,
      readOnly,
      selected,
    } = useMediaState({
      urlParsers: [parseTwitterUrl],
    });
    const width = useResizableValue('width');
    if (isVideoUrl(props.element.url)) return <UnavailableContent {...props} feature="video" />;

    return (
      <MediaToolbar plugin={MediaEmbedPlugin}>
        <PlateElement className="py-2.5" {...props}>
          <figure
            className="group relative m-0 w-full cursor-default"
            contentEditable={false}
          >
            <Resizable
              align={align}
              options={{
                align,
                maxWidth: isTweet ? 550 : '100%',
                minWidth: isTweet ? 300 : 100,
              }}
            >
              <ResizeHandle
                className={mediaResizeHandleVariants({ direction: 'left' })}
                options={{ direction: 'left' }}
              />

              {isTweet && (
                <div
                  className={cn(
                    '[&_.react-tweet-theme]:my-0',
                    !readOnly &&
                      selected &&
                      '[&_.react-tweet-theme]:ring-2 [&_.react-tweet-theme]:ring-ring [&_.react-tweet-theme]:ring-offset-2'
                  )}
                >
                  <TweetWithoutPlayback id={embed!.id!} />
                </div>
              )}

              <ResizeHandle
                className={mediaResizeHandleVariants({ direction: 'right' })}
                options={{ direction: 'right' }}
              />
            </Resizable>

            <Caption style={{ width }} align={align}>
              <CaptionTextarea placeholder="Write a caption..." />
            </Caption>
          </figure>

          {props.children}
        </PlateElement>
      </MediaToolbar>
    );
  }
);

/** Preserve tweet text and pictures, including the still preview of a video. */
function TweetWithoutPlayback({id}:{id:string}) {
  const {data, error, isLoading} = useTweet(id);
  if (isLoading) return <TweetSkeleton />;
  if (error || !data) return <TweetNotFound />;
  const stills = (media:typeof data.mediaDetails) => media?.map(item => ({...item, type:'photo' as const}));
  const quoted = data.quoted_tweet;
  return <EmbeddedTweet tweet={{...data, mediaDetails:stills(data.mediaDetails),
    ...(quoted ? {quoted_tweet:{...quoted, mediaDetails:stills(quoted.mediaDetails)}} : {})}} />;
}

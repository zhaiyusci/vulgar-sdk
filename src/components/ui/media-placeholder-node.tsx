'use client';

import * as React from 'react';
import {PlaceholderPlugin, PlaceholderProvider, updateUploadHistory} from '@platejs/media/react';
import {ImageIcon, Loader2Icon} from 'lucide-react';
import {KEYS, type TPlaceholderElement} from 'platejs';
import {PlateElement, useEditorPlugin, withHOC, type PlateElementProps} from 'platejs/react';
import {imageFiles} from '@/image-files';
import {cn} from '@/lib/utils';
import {t} from '@/i18n';
import {useUploadFile} from '@/hooks/use-upload-file';
import {UnavailableContent} from './unavailable-content';

export function PlaceholderElement(props:PlateElementProps<TPlaceholderElement>) {
  const type = props.element.mediaType;
  if (type === KEYS.img) return <ImagePlaceholder {...props} />;
  const feature = type === KEYS.video ? 'video' : type === KEYS.audio ? 'audio' : 'file';
  return <UnavailableContent {...props} feature={feature} />;
}

const ImagePlaceholder = withHOC(
  PlaceholderProvider,
  function ImagePlaceholder(props:PlateElementProps<TPlaceholderElement>) {
    const {editor, element} = props;
    const {api} = useEditorPlugin(PlaceholderPlugin);
    const {progress, uploadedFile, uploadFile, uploadingFile} = useUploadFile();
    const imageRef = React.useRef<HTMLImageElement>(null);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const id = element.id as string;
    const started = React.useRef(false);

    React.useEffect(() => {
      if (started.current || editor.api.isReadOnly()) return;
      const file = api.placeholder.getUploadingFile(id);
      if (file) {
        started.current = true;
        void uploadFile(file);
      }
    }, [api.placeholder, editor, id, uploadFile]);

    React.useEffect(() => {
      if (!uploadedFile || editor.api.isReadOnly()) return;
      const at = editor.api.findPath(element);
      if (!at) return;
      editor.tf.withoutSaving(() => {
        editor.tf.removeNodes({at});
        const node = {
          children:[{text:''}],
          initialHeight:imageRef.current?.height,
          initialWidth:imageRef.current?.width,
          isUpload:true,
          name:'',
          placeholderId:id,
          type:KEYS.img,
          url:uploadedFile.url,
        };
        editor.tf.insertNodes(node, {at});
        updateUploadHistory(editor, node);
      });
      api.placeholder.removeUploadingFile(id);
    }, [api.placeholder, editor, element, id, uploadedFile]);

    return (
      <PlateElement className="my-1" {...props}>
        {uploadingFile ? <ImageProgress file={uploadingFile} imageRef={imageRef} progress={progress} /> :
          <div contentEditable={false}>
            <button type="button" disabled={editor.api.isReadOnly()} className="flex items-center gap-3 rounded-sm bg-muted p-3 text-sm" onClick={() => inputRef.current?.click()}>
              <ImageIcon />{t('Add an image')}
            </button>
            <input type="file" hidden ref={inputRef} accept="image/*" multiple onChange={event => {
              const selected = event.currentTarget.files;
              if (!selected || editor.api.isReadOnly()) return;
              const [first, ...rest] = Array.from(imageFiles(selected));
              if (!first) return;
              void uploadFile(first);
              if (rest.length) {
                const transfer = new DataTransfer();
                for (const file of rest) transfer.items.add(file);
                editor.getTransforms(PlaceholderPlugin).insert.media(transfer.files);
              }
              event.currentTarget.value = '';
            }} />
          </div>}
        {props.children}
      </PlateElement>
    );
  }
);

function ImageProgress({
  className,
  file,
  imageRef,
  progress = 0,
}: {
  file: File;
  className?: string;
  imageRef?: React.RefObject<HTMLImageElement | null>;
  progress?: number;
}) {
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Store the object URL tied to this File and revoke it on cleanup.
    setObjectUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!objectUrl) {
    return null;
  }

  return (
    <div className={cn('relative', className)} contentEditable={false}>
      <img
        ref={imageRef}
        className="h-auto w-full rounded-sm object-cover"
        alt={file.name}
        src={objectUrl}
      />
      {progress < 100 && (
        <div className="absolute right-1 bottom-1 flex items-center space-x-2 rounded-full bg-black/50 px-1 py-0.5">
          <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
          <span className="font-medium text-white text-xs">
            {Math.round(progress)}%
          </span>
        </div>
      )}
    </div>
  );
}

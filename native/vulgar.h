/* SPDX-License-Identifier: GPL-3.0-or-later */
#ifndef VULGAR_EMBED_H
#define VULGAR_EMBED_H
#include <stdint.h>
#ifdef _WIN32
# ifdef VN_BUILD
#  define VN_API __declspec(dllexport)
# else
#  define VN_API __declspec(dllimport)
# endif
#else
# define VN_API __attribute__((visibility("default")))
#endif
#ifdef __cplusplus
extern "C" {
#endif
typedef struct vn_editor vn_editor;
typedef enum { VN_DOCUMENT=1, VN_FORMULA=2 } vn_mode;
typedef enum { VN_PDF=1, VN_SVG=2 } vn_format;
/* All calls run on the GUI thread. UTF-8 inputs. Returns NULL/0 on error.
   assets is the SDK assets directory. The new widget begins hidden.
   parent_hwnd may be 0 (also for embedding via vn_qwidget). */
VN_API vn_editor *vn_create(vn_mode mode, const char *assets, uintptr_t parent_hwnd);
VN_API int vn_show(vn_editor *editor, int width_px, int height_px);
VN_API void *vn_qwidget(vn_editor *editor);
/* Maximum line width on the live editing surface. */
VN_API int vn_set_layout_width(vn_editor *editor, double points);
VN_API int vn_set_text(vn_editor *editor, const char *paragraph);
VN_API int vn_set_latex(vn_editor *editor, const char *latex);
VN_API int vn_load(vn_editor *editor, const char *native_json);
VN_API char *vn_save(vn_editor *editor);
VN_API void vn_free(char *string);
/* width_pt is the text measure, 72 points per inch. height_pt=0 fits
   content on one sheet. Positive height paginates a PDF. SVG is one sheet. */
VN_API int vn_export(vn_editor *editor, vn_format format, double width_pt, double height_pt, const char *path);
VN_API const char *vn_last_error(void);
VN_API void vn_process_events(void);
VN_API int vn_destroy(vn_editor *editor);
VN_API void vn_shutdown(void);
#ifdef __cplusplus
}
#endif
#endif

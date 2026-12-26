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
typedef enum { VN_DOCUMENT=1, VN_FORMULA=2, VN_BLOCK=3 } vn_mode;
/* VN_SVG keeps the legacy outlined output. VN_SVG_PAGE returns the exact
   SVG used in the offline HTML, including positioned, selectable text. */
typedef enum { VN_PDF=1, VN_SVG=2, VN_SVG_PAGE=3 } vn_format;
/* All calls run on the GUI thread. UTF-8 inputs. Returns NULL/0 on error.
   assets is the SDK assets directory. The new widget begins hidden.
   parent_hwnd may be 0 (also for embedding via vn_qwidget). */
VN_API vn_editor *vn_create(vn_mode mode, const char *assets, uintptr_t parent_hwnd);
/* Same lifetime as vn_create. Optional UTF-8 JSON uses the web SDK's features,
   e.g. {"features":{"equationNumbering":false}}. NULL selects defaults. */
VN_API vn_editor *vn_create_with_options(vn_mode mode, const char *assets, uintptr_t parent_hwnd, const char *options_json);
VN_API int vn_show(vn_editor *editor, int width_px, int height_px);
VN_API void *vn_qwidget(vn_editor *editor);
/* Editing width in points. In VN_BLOCK this includes padding and is saved. */
VN_API int vn_set_layout_width(vn_editor *editor, double points);
VN_API int vn_set_text(vn_editor *editor, const char *paragraph);
VN_API int vn_set_latex(vn_editor *editor, const char *latex);
/* VN_BLOCK accepts a block snapshot or a native document. */
VN_API int vn_load(vn_editor *editor, const char *native_json);
VN_API char *vn_save(vn_editor *editor);
/* VN_BLOCK only. Pass a JSON object with the BlockStyle fields to change.
   For example: {"paddingPt":6,"equationNumberOffset":3}. */
VN_API int vn_set_block_style(vn_editor *editor, const char *style_json);
/* Count numbered equations without exporting a scene. VN_BLOCK only. */
VN_API int vn_measure_equation_count(vn_editor *editor, int *count);
/* VN_BLOCK only. The first function returns the entire VectorBlock as UTF-8
   JSON, including vectorScene, dimensions, editable content and formula count.
   The second returns the self-contained HTML snapshot. Both use the live width.
   Free these strings and vn_save results with vn_free. */
VN_API char *vn_export_vector_block(vn_editor *editor);
VN_API char *vn_export_block_html(vn_editor *editor);
VN_API void vn_free(char *string);
/* width_pt is the text measure, 72 points per inch. height_pt=0 fits
   content on one sheet. Positive height paginates a PDF. SVG is one sheet.
   For VN_BLOCK pass 0,0 to use its authored width and automatic height.
   A nonzero width must equal the block width. */
VN_API int vn_export(vn_editor *editor, vn_format format, double width_pt, double height_pt, const char *path);
VN_API const char *vn_last_error(void);
VN_API void vn_process_events(void);
VN_API int vn_destroy(vn_editor *editor);
VN_API void vn_shutdown(void);
#ifdef __cplusplus
}
#endif
#endif

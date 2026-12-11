/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Build this file as C. No Qt or C++ headers are used by the host. */
#include "vulgar.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
static vn_editor *visible;
static LRESULT CALLBACK window_proc(HWND window,UINT msg,WPARAM w,LPARAM l) {
    if(msg==WM_SIZE && visible && LOWORD(l) && HIWORD(l)){vn_show(visible,LOWORD(l),HIWORD(l));return 0;}
    if(msg==WM_CLOSE){PostQuitMessage(0);return 0;}
    return DefWindowProcW(window,msg,w,l);
}
#endif
static const char paragraph[] =
    "{\"version\":1,\"value\":[{\"type\":\"p\",\"children\":["
    "{\"text\":\"For a \",\"bold\":true},{\"text\":\"particle moving in one dimension, the normalized amplitude is \"},"
    "{\"type\":\"inline_equation\",\"id\":\"amplitude\",\"texExpression\":\"\\\\frac{1}{\\\\sqrt{2}}\","
    "\"display\":false,\"numbered\":false,\"children\":[{\"text\":\"\"}]},"
    "{\"text\":\". The same expression can occur inside a paragraph and the surrounding words wrap at the requested width.\"}]}]}";
static const char blockDocument[] =
    "{\"version\":1,\"value\":[{\"type\":\"p\",\"children\":["
    "{\"text\":\"A highlighted \",\"bold\":true,\"backgroundColor\":\"#fff099\"},"
    "{\"type\":\"inline_equation\",\"id\":\"inline\",\"texExpression\":\"\\\\frac{x}{2}\",\"children\":[{\"text\":\"\"}]},"
    "{\"text\":\" and two numbered equations reflow at the chosen width.\"}]},"
    "{\"type\":\"equation\",\"id\":\"first\",\"texExpression\":\"a=b\",\"numbered\":true,\"children\":[{\"text\":\"\"}]},"
    "{\"type\":\"equation\",\"id\":\"second\",\"texExpression\":\"c=d\",\"numbered\":true,\"children\":[{\"text\":\"\"}]}]}";

static int write_result(const char *folder,int width,const char *extension,char *value){
    if(!value)return 0;
    char path[4096];
    int n=snprintf(path,sizeof(path),"%s/block-%d.%s",folder,width,extension);
    FILE *file=n>=0 && n<(int)sizeof(path)?fopen(path,"wb"):NULL;
    int ok=file && fputs(value,file)>=0;
    if(file && fclose(file)!=0)ok=0;
    vn_free(value);
    if(ok)puts(path);else fprintf(stderr,"Could not write the block %s file.\n",extension);
    return ok;
}
int main(int argc,char **argv){
    if(argc!=4){fprintf(stderr,"Usage: vn_example ASSETS formula|paragraph|block OUTPUT_DIR|--edit|--check-host\n");return 2;}
    int formula=strcmp(argv[2],"formula")==0;
    int block=strcmp(argv[2],"block")==0;
    if(!formula && !block && strcmp(argv[2],"paragraph")!=0)return 2;
    uintptr_t parent=0;
    int edit=strcmp(argv[3],"--edit")==0;
    int check=strcmp(argv[3],"--check-host")==0;
#ifdef _WIN32
    HWND window=NULL;
    if(edit || check){
        WNDCLASSW wc={0};wc.lpfnWndProc=window_proc;wc.hInstance=GetModuleHandleW(NULL);wc.lpszClassName=L"VNEmbedDemo";
        RegisterClassW(&wc);
        window=CreateWindowW(wc.lpszClassName,L"Vulgar Notes C host",WS_OVERLAPPEDWINDOW,
                CW_USEDEFAULT,CW_USEDEFAULT,1000,720,NULL,NULL,wc.hInstance,NULL);
        if(!window)return 1;
        parent=(uintptr_t)window;
    }
#else
    if(edit || check){fprintf(stderr,"This native-window example needs Windows.\n");return 2;}
#endif
    vn_editor *ed=vn_create(block?VN_BLOCK:formula?VN_FORMULA:VN_DOCUMENT,argv[1],parent);
    int ok=ed!=NULL;
    if(ok)ok=formula?vn_set_latex(ed,"S=\\frac{1}{\\sqrt{2}}+a+b+c+d+e+f+g+h+i+j+k+l+m+n"):
                     vn_load(ed,block?blockDocument:paragraph);
    if(ok && block)ok=vn_set_block_style(ed,
        "{\"paddingPt\":6,\"fillColor\":\"#f5f8ff\",\"borderColor\":\"#315b96\","
        "\"borderWidthPt\":1,\"fontSize\":15,\"equationNumberOffset\":3}");
    if(ok){
        char *data=vn_save(ed);
        ok=data && vn_load(ed,data);
        vn_free(data);
    }
    if(ok)ok=vn_set_layout_width(ed,300);
    if(ok && block){
        int count=0;
        ok=vn_measure_equation_count(ed,&count);
        if(ok && count!=2){fprintf(stderr,"Expected two numbered formulas, got %d.\n",count);ok=0;}
    }
#ifdef _WIN32
    if(ok && check){
        ok=vn_show(ed,640,480);
        vn_process_events();
        HWND child=GetWindow(window,GW_CHILD);
        ok=ok && child && GetParent(child)==window;
        if(ok && !formula)ok=vn_set_text(ed,"Text entered by the C host.");
        if(!ok)fprintf(stderr,"Native child-window check failed.\n");
    }
    if(ok && edit){
        RECT rect;GetClientRect(window,&rect);
        visible=ed;ok=vn_show(ed,rect.right,rect.bottom);ShowWindow(window,SW_SHOW);
        MSG msg;
        while(ok){
            if(PeekMessageW(&msg,NULL,0,0,PM_REMOVE)){
                if(msg.message==WM_QUIT)break;
                TranslateMessage(&msg);DispatchMessageW(&msg);
            }else{vn_process_events();MsgWaitForMultipleObjects(0,NULL,FALSE,10,QS_ALLINPUT);}
        }
        visible=NULL;
    }
#endif
    for(int width=150;ok && !edit && !check && width<=300;width+=150){
        if(block){
            ok=vn_set_layout_width(ed,width) &&
                write_result(argv[3],width,"json",vn_export_vector_block(ed)) &&
                write_result(argv[3],width,"html",vn_export_block_html(ed));
        }
        for(int f=VN_PDF;ok && f<=VN_SVG;f++){
            char path[4096];
            if(snprintf(path,sizeof(path),"%s/%s-%d.%s",argv[3],argv[2],width,f==VN_PDF?"pdf":"svg")>=(int)sizeof(path)){ok=0;break;}
            ok=vn_export(ed,(vn_format)f,block?0:width,0,path);
            if(ok)puts(path);
        }
    }
    if(!ok)fprintf(stderr,"Vulgar Notes: %s\n",vn_last_error());
    if(ed)vn_destroy(ed);
#ifdef _WIN32
    if(window)DestroyWindow(window);
#endif
    vn_shutdown();return ok?0:1;
}

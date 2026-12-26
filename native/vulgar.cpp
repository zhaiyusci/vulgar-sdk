// SPDX-License-Identifier: GPL-3.0-or-later
#include "vulgar.h"
#include "assetserver.h"
#include <QApplication>
#include <QBuffer>
#include <QElapsedTimer>
#include <QFileInfo>
#include <QDir>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QPageLayout>
#include <QPdfDocument>
#include <QProcess>
#include <QSaveFile>
#include <QStandardPaths>
#include <QTemporaryDir>
#include <QThread>
#include <QUrl>
#include <QUrlQuery>
#include <QUuid>
#include <QWebEnginePage>
#include <QWebEngineProfile>
#include <QWebEngineSettings>
#include <QWebEngineView>
#include <QWindow>
#include <QPointer>
#include <QScopedValueRollback>
#include <cmath>
#include <cstring>
#include <memory>
#include <optional>
#include <stdexcept>
#ifdef _WIN32
#include <windows.h>
#endif

namespace {
thread_local QByteArray lastError;
QApplication *ownedApp = nullptr;
int liveEditors = 0;
void fail(const QString &message) { throw std::runtime_error(message.toUtf8().constData()); }
void require(bool ok, const QString &why) { if (!ok) fail(why); }
QString input(const char *value) {
    require(value, "Missing UTF-8 argument.");
    return QString::fromUtf8(value);
}
void initialize() {
    if (!QCoreApplication::instance()) {
        static int argc = 1;
        static char name[] = "vulgar-embed";
        static char *argv[] = {name, nullptr};
        ownedApp = new QApplication(argc, argv);
        ownedApp->setQuitOnLastWindowClosed(false);
    }
    require(qobject_cast<QApplication *>(QCoreApplication::instance()), "Embedding requires QApplication.");
    require(qApp->thread() == QThread::currentThread(), "Call from the GUI thread.");
}
template<class Predicate> void waitFor(Predicate done, const char *stage, int timeout = 125000) {
    QElapsedTimer timer;
    timer.start();
    while (!done()) {
        if (timer.elapsed() >= timeout) fail(QString("Timed out during %1.").arg(stage));
        QCoreApplication::processEvents(QEventLoop::AllEvents, 10);
        QThread::msleep(2);
    }
}
QVariant js(QWebEnginePage *page, const QString &script) {
    auto value = std::make_shared<std::optional<QVariant>>();
    page->runJavaScript(script, [value](const QVariant &result){ *value = result; });
    waitFor([&]{return value->has_value();}, "JavaScript evaluation");
    return **value;
}
// Chromium does not return JS Promises through runJavaScript. Each request owns
// a unique result slot so a late completion cannot satisfy another call.
QVariant evaluate(QWebEnginePage *page, const QString &expression) {
    const QString id = "__vn" + QUuid::createUuid().toString(QUuid::Id128);
    js(page, "Promise.resolve().then(()=>(" + expression + ")).then(v=>window." + id +
       "={ok:true,value:v},e=>window." + id + "={ok:false,error:String(e)});void 0");
    QVariantMap result;
    waitFor([&]{
        result = js(page,"(()=>{const r=window."+id+";if(r)delete window."+id+";return r})()").toMap();
        return !result.isEmpty();
    }, "editor request");
    require(result.value("ok").toBool(), result.value("error").toString());
    return result.value("value");
}
QString arguments(QJsonArray args) {
    return QString::fromUtf8(QJsonDocument(args).toJson(QJsonDocument::Compact));
}
class EditorPage : public QWebEnginePage {
public:
    EditorPage(QWebEngineProfile *profile, QUrl entry, QObject *parent)
        : QWebEnginePage(profile,parent), entry(std::move(entry)) {}
protected:
    bool acceptNavigationRequest(const QUrl &url, NavigationType, bool main) override {
        return !main || url.matches(entry,QUrl::RemoveFragment);
    }
private:
    QUrl entry;
};
void loadPage(QWebEnginePage *page,const QUrl &url) {
    auto result=std::make_shared<std::optional<bool>>();
    auto connection=QObject::connect(page,&QWebEnginePage::loadFinished,page,[result](bool ok){*result=ok;},Qt::SingleShotConnection);
    page->load(url);
    waitFor([&]{return result->has_value();},"page load");
    QObject::disconnect(connection);
    require(**result,"Could not open "+url.toString());
}
void writeFile(const QString &path,const QByteArray &data) {
    QSaveFile file(path);
    require(file.open(QIODevice::WriteOnly),file.errorString());
    require(file.write(data)==data.size(),file.errorString());
    require(file.commit(),file.errorString());
}
}

struct vn_editor {
    vn_mode mode;
    bool busy=false;
    AssetServer assets;
    QWebEngineProfile profile; // off the record, unique to this instance
    std::unique_ptr<QWindow> parentWindow;
    QPointer<QWebEngineView> view;
    ~vn_editor(){delete view.data();}
    QVariant call(const char *method,const QJsonArray &args={}) {
        return evaluate(view->page(),"window.vulgarEditor."+QString::fromLatin1(method)+"(..."+arguments(args)+")");
    }
};

namespace {
template<class Action> int run(vn_editor *ed,Action action) {
    try {
        require(ed && ed->view && qApp && qApp->thread()==QThread::currentThread(),"Invalid editor or GUI thread.");
        require(!ed->busy,"The editor is busy.");
        QScopedValueRollback<bool> guard(ed->busy,true);
        // A hidden widget can otherwise suspend animation frames and font
        // loading. The page needs a live layout even for a headless export.
        if(!ed->view->isVisible())ed->view->page()->setVisible(true);
        action();lastError.clear();return 1;
    } catch (const std::exception &e) {lastError=e.what();return 0;}
}
char *copyResult(const QString &value) {
    require(!value.isEmpty(),"The editor returned an empty result.");
    const auto bytes=value.toUtf8();
    auto copy=new char[bytes.size()+1];
    std::memcpy(copy,bytes.constData(),bytes.size()+1);
    return copy;
}
QString blockHtml(vn_editor *ed) {
    require(ed->mode==VN_BLOCK,"HTML block export requires block mode.");
    return evaluate(ed->view->page(),"window.vulgarEditor.exportBlock().then(block=>block.html)").toString();
}
QByteArray render(vn_editor *ed, vn_format format, double width, double height) {
    require(format==VN_PDF || format==VN_SVG || format==VN_SVG_PAGE,"Unknown output format.");
    const bool block=ed->mode==VN_BLOCK;
    if(block) {
        const auto authored=ed->call("getStyle").toMap().value("layoutWidthPt").toDouble();
        require(height==0,"Block height is automatic.");
        require(width==0 || width==authored,"Set the block width with vn_set_layout_width before exporting.");
        width=authored;
    }
    require(std::isfinite(width) && width>=1 && width<=14400 && std::isfinite(height) &&
            (height==0 || (height>=1 && height<=14400)),"Page dimensions must be between 1 and 14400 pt.");
    require(format==VN_PDF || height==0,"SVG requires automatic sheet height.");
    QJsonObject layout{{"widthPt",width}};
    const bool singleSheet=height==0;
    if(height) layout.insert("heightPt",height);
    if(format==VN_SVG_PAGE) {
        // Return just the page through the JS bridge, without serializing a
        // second copy of the same SVG inside the HTML or the editable file.
        const auto args=block ? QJsonArray{} : QJsonArray{layout};
        const QByteArray svg=evaluate(ed->view->page(),
            "window.vulgarEditor.exportLayout(..."+arguments(args)+")"
            ".then(result=>result.pages.length===1 ? result.pages[0].svg : '')").toString().toUtf8();
        require(svg.startsWith("<svg "),"The editor did not return a single SVG page.");
        return svg;
    }
    const QByteArray html=(block ? blockHtml(ed) : ed->call("print",{layout}).toString()).toUtf8();
    require(!html.isEmpty(),"The editor returned an empty print snapshot.");
    QTemporaryDir temp;
    require(temp.isValid(),"Cannot create a temporary print directory.");
    const QString snapshot=temp.filePath("print.html");
    writeFile(snapshot,html);
    QWebEnginePage printer(&ed->profile);
    loadPage(&printer,QUrl::fromLocalFile(snapshot));
    // A page can declare local-only faces for consistent synthetic bold.
    // The same fallback stack used in the editor applies on a host without
    // those fonts. An embedded font or image must still load successfully.
    height=evaluate(&printer,R"JS((async()=>{
        void document.body.offsetHeight;
        await document.fonts.ready;
        function failedFont(face) {
            if(face.status!=='error') return false;
            for(const sheet of document.styleSheets) for(const rule of sheet.cssRules) {
                if(rule.type!==CSSRule.FONT_FACE_RULE||rule.style.fontFamily!==face.family) continue;
                const src=rule.style.getPropertyValue('src');
                if(src.startsWith('local(')&&!src.includes('url(')) return false;
            }
            return true;
        }
        if([...document.fonts].some(failedFont)||[...document.images].some(i=>!i.complete||!i.naturalWidth))
            throw Error('A print resource failed to load');
        return Number(document.querySelector('meta[name=vn-page-height-pt]').content);
    })())JS").toDouble();
    require(height>=1 && height<=14400,"The print snapshot has an invalid height.");
    QPageSize size(QSizeF(width,height),QPageSize::Point,"Custom",QPageSize::ExactMatch);
    QPageLayout sheet(size,QPageLayout::Portrait,QMarginsF(0,0,0,0),QPageLayout::Point);
    auto pdf=std::make_shared<std::optional<QByteArray>>();
    printer.printToPdf([pdf](const QByteArray &data){*pdf=data;},sheet);
    waitFor([&]{return pdf->has_value();},"PDF generation");
    require((**pdf).startsWith("%PDF-"),"The PDF renderer failed.");
    if(singleSheet){
        QBuffer buffer;
        buffer.setData(**pdf);buffer.open(QIODevice::ReadOnly);
        QPdfDocument document;
        document.load(&buffer);
        require(document.pageCount()==1,"The content did not fit on one sheet.");
    }
    if(format==VN_PDF)return **pdf;
    const QString pdfPath=temp.filePath("page.pdf"),svgPath=temp.filePath("page.svg");
    writeFile(pdfPath,**pdf);
    QProcess converter;
    const auto program=QStandardPaths::findExecutable("pdftocairo",{QCoreApplication::applicationDirPath()});
    converter.start(program.isEmpty()?QStringLiteral("pdftocairo"):program,{"-svg",pdfPath,svgPath});
    require(converter.waitForStarted(),"SVG export requires Poppler's pdftocairo on PATH.");
    waitFor([&]{return converter.state()==QProcess::NotRunning;},"SVG conversion");
    require(converter.exitStatus()==QProcess::NormalExit && converter.exitCode()==0,
            "SVG conversion failed: "+QString::fromUtf8(converter.readAllStandardError()));
    QFile svg(svgPath);
    require(svg.open(QIODevice::ReadOnly),svg.errorString());
    const auto data=svg.readAll();
    require(data.contains("<svg"),"The converter returned an invalid SVG.");
    return data;
}
}

vn_editor *vn_create(vn_mode mode,const char *assets,uintptr_t parent) {
    return vn_create_with_options(mode, assets, parent, nullptr);
}
vn_editor *vn_create_with_options(vn_mode mode,const char *assets,uintptr_t parent,const char *options_json) {
    try {
        QUrlQuery featureQuery;
        if (options_json) {
            const auto options = QJsonDocument::fromJson(QByteArray(options_json));
            require(options.isObject(), "Expected a JSON object for editor options.");
            const auto features = options.object().value("features");
            require(features.isUndefined() || features.isObject(), "Expected a features object.");
            const auto settings = features.toObject();
            const auto numbering = settings.value("equationNumbering");
            if (!numbering.isUndefined()) {
                require(numbering.isBool(), "features.equationNumbering must be a boolean.");
                featureQuery.addQueryItem("equationNumbering", numbering.toBool() ? "1" : "0");
            }
            const auto fonts = settings.value("mathFonts");
            if (!fonts.isUndefined()) {
                const auto fontMode = fonts.toString();
                require(fontMode == "default" || fontMode == "all", "features.mathFonts must be 'default' or 'all'.");
                featureQuery.addQueryItem("mathFonts", fontMode);
            }
        }
        initialize();
        require(mode==VN_FORMULA || mode==VN_DOCUMENT || mode==VN_BLOCK,"Unknown editor mode.");
        const QString path=QDir(input(assets)).absoluteFilePath(mode==VN_BLOCK?"block.html":mode==VN_FORMULA?"formula.html":"document.html");
        require(QFileInfo(path).isFile(),"Missing SDK assets: "+path);
        auto ed=std::make_unique<vn_editor>();
        ed->mode=mode;ed->view=new QWebEngineView;
        auto url=ed->assets.open(QFileInfo(path).absolutePath(),QFileInfo(path).fileName());
        if (!featureQuery.isEmpty()) url.setQuery(featureQuery);
        auto *page=new EditorPage(&ed->profile,url,ed->view);
        ed->view->setPage(page);
        ed->view->resize(950,650);
#ifdef _WIN32
        if(parent){
            auto owner=reinterpret_cast<HWND>(parent);
            require(IsWindow(owner),"Invalid parent HWND.");
            ed->view->setWindowFlags(Qt::FramelessWindowHint|Qt::Window);
            ed->parentWindow.reset(QWindow::fromWinId(static_cast<WId>(parent)));
            require(bool(ed->parentWindow),"Cannot wrap the parent HWND.");
            ed->view->winId();
            ed->view->windowHandle()->setParent(ed->parentWindow.get());
            ed->view->move(0,0);
        }
#else
        require(!parent,"Use vn_qwidget to parent this editor.");
#endif
        loadPage(page,url);
        waitFor([&]{return js(page,"Boolean(window.vulgarEditor)").toBool();},"editor initialization",20000);
        ++liveEditors;lastError.clear();return ed.release();
    }catch(const std::exception &e){lastError=e.what();return nullptr;}
}
int vn_show(vn_editor *ed,int width,int height){
    return run(ed,[&]{
        require(width>0 && height>0,"Invalid view size.");
        ed->view->resize(width,height);ed->view->show();
        if(ed->parentWindow){
            // QWidget can recreate its native window when first shown.
            auto *window=ed->view->windowHandle();
            if(window->parent()!=ed->parentWindow.get())window->setParent(ed->parentWindow.get());
            window->setGeometry(0,0,width,height);
        }
    });
}
void *vn_qwidget(vn_editor *ed){return ed?ed->view.data():nullptr;}
int vn_set_layout_width(vn_editor *ed,double points){
    return run(ed,[&]{require(std::isfinite(points) && points>=1 && points<=14400,"Invalid layout width in points.");ed->call("setWidth",{points});});
}
int vn_set_text(vn_editor *ed,const char *value){
    return run(ed,[&]{require(ed->mode==VN_DOCUMENT || ed->mode==VN_BLOCK,"Use document or block mode for a paragraph.");ed->call("text",{input(value)});});
}
int vn_set_latex(vn_editor *ed,const char *value){
    return run(ed,[&]{require(ed->mode==VN_FORMULA,"Use formula mode for LaTeX.");ed->call("latex",{input(value)});});
}
int vn_load(vn_editor *ed,const char *value){return run(ed,[&]{ed->call("load",{input(value)});});}
char *vn_save(vn_editor *ed){
    char *result=nullptr;
    run(ed,[&]{result=copyResult(ed->call("save").toString());});
    return result;
}
int vn_set_block_style(vn_editor *ed,const char *style){
    return run(ed,[&]{
        require(ed->mode==VN_BLOCK,"Block styles require block mode.");
        const auto parsed=QJsonDocument::fromJson(input(style).toUtf8());
        require(parsed.isObject(),"Expected a JSON object with block style fields.");
        ed->call("setStyle",{parsed.object()});
    });
}
int vn_measure_equation_count(vn_editor *ed,int *count){
    return run(ed,[&]{
        require(ed->mode==VN_BLOCK && count,"Expected a block editor and a count pointer.");
        bool ok=false;
        const int measured=ed->call("measureEquationNumberCount").toInt(&ok);
        require(ok && measured>=0,"The editor returned an invalid equation count.");
        *count=measured;
    });
}
char *vn_export_vector_block(vn_editor *ed){
    char *result=nullptr;
    run(ed,[&]{
        require(ed->mode==VN_BLOCK,"Vector block export requires block mode.");
        // Stringify in the web engine to avoid reconstructing nested objects
        // and converting path coordinates through QVariant.
        result=copyResult(evaluate(ed->view->page(),
            "window.vulgarEditor.exportVectorBlock().then(block=>JSON.stringify(block))").toString());
    });
    return result;
}
char *vn_export_block_html(vn_editor *ed){
    char *result=nullptr;
    run(ed,[&]{result=copyResult(blockHtml(ed));});
    return result;
}
void vn_free(char *value){delete[] value;}
int vn_export(vn_editor *ed,vn_format format,double width,double height,const char *path){
    return run(ed,[&]{const auto target=input(path);require(!target.isEmpty(),"Missing output path.");writeFile(target,render(ed,format,width,height));});
}
const char *vn_last_error(){return lastError.constData();}
void vn_process_events(){if(qApp)qApp->processEvents();}
int vn_destroy(vn_editor *ed){
    if(!ed || ed->busy || !qApp || qApp->thread()!=QThread::currentThread()){lastError="Invalid editor, busy editor or wrong thread.";return 0;}
    delete ed;--liveEditors;return 1;
}
void vn_shutdown(){if(!liveEditors && ownedApp && ownedApp->thread()==QThread::currentThread()){delete ownedApp;ownedApp=nullptr;}}

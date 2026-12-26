// SPDX-License-Identifier: GPL-3.0-or-later
#include "vulgar.h"
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QByteArray>
#include <QFile>
#include <QPdfDocument>
#include <QTemporaryDir>
#include <cstdio>
#include <memory>
#include <stdexcept>

namespace {
void check(bool condition,const char *message){
    if(!condition)throw std::runtime_error(message);
}
QByteArray take(char *data){
    const std::unique_ptr<char,decltype(&vn_free)> owner(data,&vn_free);
    check(data!=nullptr,"Missing native string result.");
    return QByteArray(data);
}
// Hidden editors have to lay out the whole document before the first
// export, even if the host has never shown a widget or scrolled the view.
void checkPages(vn_mode mode,const char *assets){
    const std::unique_ptr<vn_editor,decltype(&vn_destroy)> editor(vn_create(mode,assets,0),&vn_destroy);
    auto *ed=editor.get();
    constexpr double width=289.34;
    check(ed&&vn_set_layout_width(ed,width),"Cannot open a hidden editor at the requested width.");
    if(mode==VN_FORMULA){
        check(vn_set_latex(ed,R"(\sqrt{\frac{a}{b}})"),"Cannot set formula input.");
    }else{
        QByteArray source=R"({"version":1,"typography":{"bodyFont":"SimSun, serif","bodyPt":12,"mathFont":"mathjax-noto","mathPt":null},
            "value":[{"type":"p","children":[{"text":"Start ","bold":true},
            {"type":"inline_equation","id":"root","texExpression":"\\sqrt{x}","children":[{"text":""}]},
            {"text":" end"}]})";
        for(int i=1;i<=40;i++){
            source+=R"(,{"type":"p","children":[{"text":"Line )";
            source+=QByteArray::number(i);
            source+=R"("}]})";
        }
        source+="]}";
        check(vn_load(ed,source.constData()),"Cannot load the long document.");
    }
    QTemporaryDir temp;
    check(temp.isValid(),"Cannot store the native sheets.");
    const auto svgPath=temp.filePath("page.svg"),pdfPath=temp.filePath("print.pdf");
    check(vn_export(ed,VN_SVG_PAGE,width,0,svgPath.toUtf8()),"Cannot export the direct SVG.");
    QFile file(svgPath);
    check(file.open(QIODevice::ReadOnly),"Cannot read the direct SVG.");
    const auto svg=file.readAll();
    check(svg.contains("width=\"289.34pt\"")&&svg.contains("data-c=\"221A\""),
          "Missing radical or wrong authored page width.");
    if(mode==VN_DOCUMENT){
        check(svg.count(">Line ")==40&&svg.contains(">Line 40<"),
              "Initial export skipped paragraphs outside the viewport.");
        check(svg.contains("local(\"SimSun\")")&&svg.contains(">Start "),
              "The local body font or bold text was lost.");
    }
    check(vn_export(ed,VN_PDF,width,mode==VN_DOCUMENT?260:0,pdfPath.toUtf8()),"Cannot export PDF.");
    QPdfDocument pdf;
    check(pdf.load(pdfPath)==QPdfDocument::Error::None,"Cannot read the native PDF.");
    check(mode==VN_DOCUMENT?pdf.pageCount()>1:pdf.pageCount()==1,"Unexpected PDF page count.");
}

QJsonObject scene(vn_editor *editor,int width){
    check(vn_set_layout_width(editor,width),"Cannot set the block width.");
    const auto result=QJsonDocument::fromJson(take(vn_export_vector_block(editor))).object();
    const auto vector=result.value("vectorScene").toObject();
    check(result.value("widthPt").toDouble()==width && vector.value("widthPt").toDouble()==width-16,
          "The block and scene widths do not include the expected padding.");
    check(result.value("heightPt").toDouble()==vector.value("heightPt").toDouble()+16 &&
          result.value("contentHeightPt")==vector.value("heightPt"),"Height did not follow content.");
    check(result.value("equationNumberOffset").toInt()==3 && result.value("equationNumberCount").toInt()==2,
          "Lost the numbering context.");
    check(result.value("fillColor").toString()=="#f4f7ff","Lost the block style.");
    int glyphs=0,text=0;
    for(const auto &item:vector.value("items").toArray()){
        const auto box=item.toObject();
        if(box.value("kind").toString()=="svg" && box.value("svg").toString().contains("<svg"))++glyphs;
        if(box.value("kind").toString()=="text" && !box.value("text").toString().isEmpty())++text;
    }
    check(glyphs==3 && text>0,"Expected text, one inline formula and two display formulas.");
    const auto html=take(vn_export_block_html(editor));
    check(html.contains("vn-page-height-pt") && html.contains("#f4f7ff"),"Incomplete block HTML.");
    QTemporaryDir temp;
    check(temp.isValid(),"Could not create temporary test directory.");
    const auto path=temp.filePath("layout.svg");
    check(vn_export(editor,VN_SVG_PAGE,width,0,path.toUtf8()),"Cannot read the original SVG page.");
    QFile page(path);
    check(page.open(QIODevice::ReadOnly),"Missing SVG page.");
    const auto svg=page.readAll();
    check(svg.contains("<text ") && svg.contains("data-vn-page=") && html.contains(svg),
          "SVG does not match the page used by the HTML snapshot.");
    return result;
}
}

int main(int argc,char **argv){
    if(argc!=2)return 2;
    int status=0;
    try{
        checkPages(VN_FORMULA,argv[1]);
        checkPages(VN_DOCUMENT,argv[1]);
        const std::unique_ptr<vn_editor,decltype(&vn_destroy)> editor(vn_create(VN_BLOCK,argv[1],0),&vn_destroy);
        auto *ed=editor.get();
        check(ed!=nullptr,"Cannot open the block editor.");
        check(!vn_set_block_style(ed,"[]") && !vn_set_block_style(ed,R"({"borderWidthPt":-1})"),
              "Invalid styles were accepted.");
        check(!vn_set_latex(ed,"x"),"Accepted a formula-mode call on a block.");
        check(vn_load(ed,R"({"version":1,"value":[
            {"type":"p","children":[{"text":"The paragraph wraps differently at two widths. "},
            {"type":"inline_equation","id":"inline","texExpression":"x+2","children":[{"text":""}]},
            {"text":" It includes enough words to create several lines at the narrower measure."}]},
            {"type":"equation","id":"a","texExpression":"a=b","numbered":true,"children":[{"text":""}]},
            {"type":"equation","id":"b","texExpression":"b=c","numbered":true,"children":[{"text":""}]}]})"),
            "Cannot load a native mixed document.");
        check(vn_set_block_style(ed,R"({"paddingPt":8,"fillColor":"#f4f7ff","equationNumberOffset":3})"),
              "Cannot apply block typography and frame settings.");
        const auto snapshot=take(vn_save(ed));
        check(!vn_load(ed,R"({"version":1})") && take(vn_save(ed))==snapshot,
              "An invalid block file replaced the current document.");
        check(vn_set_text(ed,"Replacement") && vn_load(ed,snapshot.constData()),"Block round trip failed.");
        int count=-1;
        check(vn_measure_equation_count(ed,&count) && count==2,"Independent count failed.");
        check(!vn_create_with_options(VN_BLOCK,argv[1],0,R"({"features":{"equationNumbering":"false"}})"),
              "Invalid host feature type accepted.");
        check(!vn_create_with_options(VN_BLOCK,argv[1],0,R"({"features":{"mathFonts":1}})"),
              "Invalid math font option accepted.");
        const std::unique_ptr<vn_editor,decltype(&vn_destroy)> restricted(
            vn_create_with_options(VN_BLOCK,argv[1],0,R"({"features":{"equationNumbering":false,"mathFonts":"default"}})"),&vn_destroy);
        check(restricted && vn_load(restricted.get(),snapshot.constData()),"Could not reopen in the unnumbered host.");
        check(vn_measure_equation_count(restricted.get(),&count) && count==0,"Restricted block still counts equations.");
        const auto vector=QJsonDocument::fromJson(take(vn_export_vector_block(restricted.get()))).object();
        check(vector.value("equationNumberCount").toInt(-1)==0,"Restricted vector export still counts equations.");
        const auto narrow=scene(ed,150), wide=scene(ed,300);
        check(narrow.value("heightPt").toDouble()>wide.value("heightPt").toDouble(),
              "Wider content did not reflow to a shorter block.");
        std::puts("Native formula, paginated document, block round trip, HTML, SVG and PDF passed.");
    }catch(const std::exception &e){
        std::fprintf(stderr,"%s %s\n",e.what(),vn_last_error());
        status=1;
    }
    vn_shutdown();
    return status;
}

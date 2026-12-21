// SPDX-License-Identifier: GPL-3.0-or-later
#include "assetserver.h"
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QMimeDatabase>
#include <QRandomGenerator>
#include <QTcpSocket>
#include <QTimer>
#include <stdexcept>

QUrl AssetServer::open(const QString &directory,const QString &entry){
    const auto root=QFileInfo(directory).canonicalFilePath();
    if(root.isEmpty() || !QFileInfo(root).isDir())
        throw std::runtime_error("Cannot find the SDK asset directory.");
    // A system-assigned port can be denied by Chromium (e.g. 6666).
    // Bind directly without probing or releasing a candidate port first.
    for(int attempt=0;attempt<16;++attempt){
        const auto port=QRandomGenerator::global()->bounded(49152,65536);
        if(listen(QHostAddress::LocalHost,static_cast<quint16>(port)))break;
    }
    if(!isListening())
        throw std::runtime_error("Cannot open the SDK asset directory on loopback.");
    const QByteArray host="127.0.0.1:"+QByteArray::number(serverPort());
    connect(this,&QTcpServer::newConnection,this,[this,root,host]{
        while(auto *socket=nextPendingConnection()){
            socket->setReadBufferSize(16385);
            connect(socket,&QTcpSocket::disconnected,socket,&QObject::deleteLater);
            QTimer::singleShot(15000,socket,[socket]{socket->disconnectFromHost();});
            connect(socket,&QTcpSocket::readyRead,socket,[socket,root,host]{
                if(socket->property("answered").toBool())return;
                const QByteArray header=socket->peek(16385);
                if(!header.contains("\r\n\r\n") && header.size()<=16384)return;
                socket->setProperty("answered",true);
                const auto lines=header.left(header.indexOf("\r\n\r\n")).split('\n');
                const auto request=lines.value(0).trimmed().split(' ');
                bool validHost=false;
                for(const auto &line:lines){
                    if(line.toLower().startsWith("host:"))validHost=line.mid(5).trimmed()==host;
                }
                const auto url=QUrl::fromEncoded(request.value(1),QUrl::StrictMode);
                auto name=url.path(QUrl::FullyDecoded);
                const auto target=QFileInfo(QDir(root).filePath(name.mid(1))).canonicalFilePath();
                QFile file(target);
                const bool ok=header.size()<=16384 && validHost && request.value(0)=="GET" &&
                    url.isValid() && url.isRelative() && name.startsWith('/') && !name.contains('\\') &&
                    target.startsWith(root+"/") && QFileInfo(target).isFile() && file.open(QIODevice::ReadOnly);
                if(ok){
                    const auto mime=target.endsWith(".js")?QByteArray("text/javascript"):
                        QMimeDatabase().mimeTypeForFile(target,QMimeDatabase::MatchExtension).name().toUtf8();
                    socket->write("HTTP/1.1 200 OK\r\nContent-Type: "+mime+"\r\nContent-Length: "+
                        QByteArray::number(file.size())+"\r\nCross-Origin-Resource-Policy: same-origin\r\n"
                        "X-Frame-Options: SAMEORIGIN\r\nConnection: close\r\n\r\n");
                    socket->write(file.readAll());
                }else socket->write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                socket->disconnectFromHost();
            });
        }
    });
    return QUrl("http://"+QString::fromLatin1(host)+"/"+entry);
}

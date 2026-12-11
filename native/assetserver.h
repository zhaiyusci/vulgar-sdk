// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once
#include <QTcpServer>
#include <QUrl>

// Serves the installed web assets only. Document contents stay in the editor.
class AssetServer : public QTcpServer {
public:
    QUrl open(const QString &directory,const QString &entry);
};

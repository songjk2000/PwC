(function() {
    // ==================== 配置区域 ====================
    const CONFIG = {
        clickDelay: 1200,
        closeDelay: 600,
        baseUrl: window.location.origin,
        apiEndpoint: 'http://localhost:3000/api/recognize',
        colors: {
            primary: '#e0301e',
            text: '#333',
            btnPrimary: '#337ab7',
            btnDefault: '#fff',
            btnBorder: '#ccc'
        }
    };

    // ==================== 数据存储 ====================
    let collectedData = [];

    // ==================== 工具函数 ====================
    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    
    function getOriginalUrl(src) {
        let url = src.replace(/&amp;/g, '&');
        if (url.startsWith('/')) url = CONFIG.baseUrl + url;
        
        try {
            const urlObj = new URL(url);
            const attachmentId = urlObj.searchParams.get('AttachmentID');
            if (attachmentId) {
                return `${urlObj.origin}${urlObj.pathname}?AttachmentID=${attachmentId}`;
            }
            return url;
        } catch (e) {
            return url.replace(/[?&]Thumbnail=true/g, '')
                     .replace(/[?&]TimeTicks=\d+/g, '')
                     .replace(/&&/g, '&');
        }
    }

    function getThumbnailUrl(originalUrl) {
        if (originalUrl.includes('Thumbnail=true')) return originalUrl;
        const separator = originalUrl.includes('?') ? '&' : '?';
        return originalUrl + separator + 'Thumbnail=true';
    }

    function getClaimInfo(row) {
        const claimNo = row.querySelector('td.claimNo')?.textContent?.trim() || 'Unknown';
        const description = row.querySelector('td.claimDescription')?.textContent?.trim() || 'No description';
        const amount = row.querySelector('td.amount')?.textContent?.trim() || '';
        const date = row.querySelector('td.date')?.textContent?.trim() || '';
        const hasAttachment = row.querySelector('td.attachment a.legend') !== null;
        return { claimNo, description, amount, date, hasAttachment, row };
    }

    // ==================== Loading 界面 ====================
    function showLoading(text = '正在处理...') {
        const overlay = document.createElement('div');
        overlay.id = 'recognition-loading';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.85);
            z-index: 99999;
            display: flex;
            flex-direction: column;
            justify-content: center;
            align-items: center;
            color: white;
            font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
        `;
        overlay.innerHTML = `
            <div style="width: 60px; height: 60px; border: 4px solid #f3f3f3; border-top: 4px solid #e0301e; border-radius: 50%; animation: spin 1s linear infinite;"></div>
            <div id="loading-text" style="margin-top: 25px; font-size: 18px; font-weight: 500;">${text}</div>
            <div id="loading-progress" style="margin-top: 12px; font-size: 14px; opacity: 0.8;"></div>
            <div id="loading-detail" style="margin-top: 8px; font-size: 12px; opacity: 0.6;"></div>
            <style>
                @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
            </style>
        `;
        document.body.appendChild(overlay);
    }

    function hideLoading() {
        const overlay = document.getElementById('recognition-loading');
        if (overlay) document.body.removeChild(overlay);
    }

    function updateLoadingProgress(current, total) {
        const progress = document.getElementById('loading-progress');
        if (progress) progress.textContent = `正在处理第 ${current}/${total} 个报销单...`;
    }

    function updateLoadingDetail(text) {
        const el = document.getElementById('loading-detail');
        if (el) el.textContent = text;
    }

    function updateLoadingText(text) {
        const el = document.getElementById('loading-text');
        if (el) el.textContent = text;
    }

    // ==================== 图片转Base64 ====================
    async function urlToBase64(url) {
        try {
            const response = await fetch(url, { 
                credentials: 'include',
                headers: { 'Accept': 'image/*,*/*' }
            });
            
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const blob = await response.blob();
            
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => {
                    const base64 = reader.result.split(',')[1];
                    resolve(base64);
                };
                reader.onerror = () => reject(new Error('FileReader failed'));
                reader.readAsDataURL(blob);
            });
        } catch (error) {
            console.error('转换图片失败:', url, error);
            throw error;
        }
    }

    // ==================== 发送到后端识别 ====================
    async function sendImagesToBackend(selectedItems) {
        const total = selectedItems.length;
        const base64Images = [];
        const failedImages = [];
        
        showLoading('正在准备图片数据...');
        
        for (let i = 0; i < selectedItems.length; i++) {
            updateLoadingProgress(i + 1, total);
            
            try {
                const base64 = await urlToBase64(selectedItems[i].originalUrl);
                base64Images.push(base64);
            } catch (err) {
                console.error(`第 ${i+1} 张图片读取失败:`, selectedItems[i].originalUrl);
                failedImages.push(selectedItems[i].fileName);
            }
            
            if (i < selectedItems.length - 1) await sleep(50);
        }
        
        if (base64Images.length === 0) {
            hideLoading();
            alert('没有成功读取到任何图片，请检查网络连接或刷新页面重试');
            return;
        }
        
        updateLoadingText('正在识别发票，请稍候...');
        
        try {
            const response = await fetch(CONFIG.apiEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ images: base64Images })
            });
            
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || `服务器错误 ${response.status}`);
            }
            
            const result = await response.json();
            hideLoading();
            
            if (result.success) {
                const count = result.totalInvoices || result.newAdded || base64Images.length;
                alert(`历史报销单已识别成功并保存，共${count}张发票`);
                console.log('识别详细结果:', result);
            } else {
                alert('识别失败: ' + (result.error || '未知错误'));
            }
            
        } catch (error) {
            hideLoading();
            alert('识别请求失败: ' + error.message + '\n\n请确保后端服务已启动 (node server.js)');
            console.error('API调用错误:', error);
        }
    }

    // ==================== 样式构建器 ====================
    function createButton(text, type = 'default', onclick) {
        const btn = document.createElement('button');
        btn.textContent = text;
        btn.onclick = onclick;
        
        const baseStyle = `
            display: inline-block;
            padding: 6px 12px;
            margin-bottom: 0;
            font-size: 14px;
            font-weight: 400;
            line-height: 1.42857143;
            text-align: center;
            white-space: nowrap;
            vertical-align: middle;
            cursor: pointer;
            user-select: none;
            border: 1px solid transparent;
            border-radius: 4px;
            transition: all 0.2s;
            font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
        `;
        
        if (type === 'primary') {
            btn.style.cssText = baseStyle + `
                color: #fff;
                background-color: ${CONFIG.colors.btnPrimary};
                border-color: #2e6da4;
            `;
            btn.onmouseover = () => { btn.style.backgroundColor = '#286090'; };
            btn.onmouseout = () => { btn.style.backgroundColor = CONFIG.colors.btnPrimary; };
        } else if (type === 'danger') {
            btn.style.cssText = baseStyle + `
                color: #fff;
                background-color: ${CONFIG.colors.primary};
                border-color: #c52d1a;
            `;
            btn.onmouseover = () => { btn.style.backgroundColor = '#c52d1a'; };
            btn.onmouseout = () => { btn.style.backgroundColor = CONFIG.colors.primary; };
        } else {
            btn.style.cssText = baseStyle + `
                color: #333;
                background-color: #fff;
                border-color: ${CONFIG.colors.btnBorder};
            `;
            btn.onmouseover = () => { btn.style.backgroundColor = '#e6e6e6'; };
            btn.onmouseout = () => { btn.style.backgroundColor = '#fff'; };
        }
        
        return btn;
    }

    // ==================== 报销单选择界面（第一个窗口） ====================
    function createClaimSelectionUI(claims) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.style.cssText = `
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0,0,0,0.6);
                z-index: 10000;
                display: flex;
                justify-content: center;
                align-items: center;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            `;

            const container = document.createElement('div');
            container.style.cssText = `
                background: white;
                width: 850px;
                max-height: 85vh;
                border-radius: 6px;
                box-shadow: 0 5px 15px rgba(0,0,0,0.5);
                display: flex;
                flex-direction: column;
                overflow: hidden;
                border: 1px solid rgba(0,0,0,0.2);
            `;

            const header = document.createElement('div');
            header.style.cssText = `
                padding: 15px;
                background: #f5f5f5;
                border-bottom: 1px solid #ddd;
                border-radius: 6px 6px 0 0;
                display: flex;
                justify-content: space-between;
                align-items: center;
            `;
            header.innerHTML = `
                <h3 style="margin:0; font-size: 18px; color: #333; font-weight: 500;">
                    请选择要识别的历史报销单
                </h3>
            `;

            const btnGroup = document.createElement('div');
            btnGroup.style.cssText = 'display: flex; gap: 8px;';
            
            const selectAllBtn = createButton('全选', 'default', () => {
                checkboxes.forEach(cb => cb.checked = true);
                updateCount();
            });
            
            const selectNoneBtn = createButton('全不选', 'default', () => {
                checkboxes.forEach(cb => cb.checked = false);
                updateCount();
            });
            
            btnGroup.appendChild(selectAllBtn);
            btnGroup.appendChild(selectNoneBtn);
            header.appendChild(btnGroup);

            const listContainer = document.createElement('div');
            listContainer.style.cssText = `
                flex: 1;
                overflow-y: auto;
                padding: 15px;
                background: #fff;
            `;

            const checkboxes = [];
            
            claims.forEach((claim, index) => {
                if (!claim.hasAttachment) return;
                
                const item = document.createElement('div');
                item.style.cssText = `
                    display: flex;
                    align-items: center;
                    padding: 12px;
                    border-bottom: 1px solid #f0f0f0;
                    transition: background-color 0.2s;
                `;
                item.onmouseover = () => item.style.backgroundColor = '#f9f9f9';
                item.onmouseout = () => item.style.backgroundColor = 'transparent';
                
                const checkboxWrapper = document.createElement('label');
                checkboxWrapper.style.cssText = `
                    display: flex;
                    align-items: center;
                    cursor: pointer;
                    flex: 1;
                    margin: 0;
                    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
                `;
                
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.dataset.index = index;
                checkbox.style.cssText = `
                    width: 16px;
                    height: 16px;
                    margin-right: 12px;
                    cursor: pointer;
                    accent-color: ${CONFIG.colors.primary};
                `;
                checkbox.checked = true;
                checkboxes.push(checkbox);
                
                const content = document.createElement('div');
                content.style.cssText = `
                    flex: 1; 
                    display: flex; 
                    justify-content: space-between; 
                    align-items: center;
                    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
                `;
                content.innerHTML = `
                    <div style="flex: 1;">
                        <div style="font-size: 14px; color: ${CONFIG.colors.text}; font-weight: 400; margin-bottom: 4px; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;">
                            ${claim.description}
                        </div>
                        <div style="font-size: 13px; color: ${CONFIG.colors.primary}; font-weight: bold; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;">
                            ${claim.claimNo}
                        </div>
                    </div>
                    <div style="text-align: right; min-width: 120px; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;">
                        <div style="font-size: 14px; color: ${CONFIG.colors.text}; font-weight: 400; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;">
                            ${claim.amount}
                        </div>
                        <div style="font-size: 14px; color: ${CONFIG.colors.text}; opacity: 0.7; margin-top: 2px; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;">
                            ${claim.date}
                        </div>
                    </div>
                `;
                
                checkboxWrapper.appendChild(checkbox);
                checkboxWrapper.appendChild(content);
                item.appendChild(checkboxWrapper);
                listContainer.appendChild(item);
            });

            const footer = document.createElement('div');
            footer.style.cssText = `
                padding: 15px;
                border-top: 1px solid #ddd;
                display: flex;
                justify-content: space-between;
                align-items: center;
                background: #f5f5f5;
                border-radius: 0 0 6px 6px;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            `;
            
            const countSpan = document.createElement('span');
            countSpan.style.cssText = `
                color: ${CONFIG.colors.text}; 
                font-size: 14px; 
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
                font-weight: 400;
            `;
            countSpan.textContent = `已选择: ${checkboxes.length}`;
            
            const footerBtns = document.createElement('div');
            footerBtns.style.cssText = 'display: flex; gap: 10px;';
            
            const cancelBtn = createButton('取消', 'default', () => {
                document.body.removeChild(overlay);
                resolve([]);
            });
            
            const startBtn = createButton('选择发票', 'danger', () => {
                const selected = [];
                checkboxes.forEach(cb => {
                    if (cb.checked) selected.push(claims[parseInt(cb.dataset.index)]);
                });
                document.body.removeChild(overlay);
                resolve(selected);
            });
            startBtn.style.padding = '6px 24px';
            
            footerBtns.appendChild(cancelBtn);
            footerBtns.appendChild(startBtn);
            footer.appendChild(countSpan);
            footer.appendChild(footerBtns);

            container.appendChild(header);
            container.appendChild(listContainer);
            container.appendChild(footer);
            overlay.appendChild(container);
            document.body.appendChild(overlay);

            const updateCount = () => {
                const checked = checkboxes.filter(cb => cb.checked).length;
                countSpan.textContent = `已选择: ${checked}`;
            };
            
            checkboxes.forEach(cb => cb.addEventListener('change', updateCount));
        });
    }

    // ==================== 图片选择界面（第二个窗口） ====================
    function createImageSelectionUI() {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.style.cssText = `
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0,0,0,0.7);
                z-index: 10001;
                display: flex;
                justify-content: center;
                align-items: center;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            `;

            const container = document.createElement('div');
            container.style.cssText = `
                background: white;
                width: 90%;
                max-width: 1000px;
                max-height: 90vh;
                border-radius: 6px;
                box-shadow: 0 5px 15px rgba(0,0,0,0.5);
                display: flex;
                flex-direction: column;
                overflow: hidden;
            `;

            const header = document.createElement('div');
            header.style.cssText = `
                padding: 15px;
                background: #f5f5f5;
                border-bottom: 1px solid #ddd;
                border-radius: 6px 6px 0 0;
                display: flex;
                justify-content: space-between;
                align-items: center;
            `;
            header.innerHTML = `
                <h3 style="margin:0; font-size: 18px; color: #333; font-weight: 500;">
                    请选择要识别的发票
                </h3>
            `;

            const btnGroup = document.createElement('div');
            btnGroup.style.cssText = 'display: flex; gap: 8px;';
            
            const selectAllBtn = createButton('全选', 'default', () => {
                imgCheckboxes.forEach(item => {
                    item.checkbox.checked = true;
                    updateCardStyle(item.card, true);
                });
                updateImageCount();
            });
            
            const selectNoneBtn = createButton('全不选', 'default', () => {
                imgCheckboxes.forEach(item => {
                    item.checkbox.checked = false;
                    updateCardStyle(item.card, false);
                });
                updateImageCount();
            });
            
            btnGroup.appendChild(selectAllBtn);
            btnGroup.appendChild(selectNoneBtn);
            header.appendChild(btnGroup);

            const gridContainer = document.createElement('div');
            gridContainer.style.cssText = `
                flex: 1;
                overflow-y: auto;
                padding: 20px;
                background: #f9f9f9;
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
                gap: 15px;
            `;

            const imgCheckboxes = [];
            let updateCardStyle;

            collectedData.forEach((data, index) => {
                const card = document.createElement('div');
                card.style.cssText = `
                    background: white;
                    border: 2px solid #ddd;
                    border-radius: 4px;
                    padding: 10px;
                    position: relative;
                    cursor: pointer;
                    transition: all 0.2s;
                `;
                
                const imgWrapper = document.createElement('div');
                imgWrapper.style.cssText = `
                    width: 100%;
                    height: 150px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: #f0f0f0;
                    border-radius: 4px;
                    overflow: hidden;
                    margin-bottom: 8px;
                `;
                
                const img = document.createElement('img');
                img.src = data.thumbUrl;
                img.style.cssText = 'max-width: 100%; max-height: 100%; object-fit: contain;';
                img.onerror = () => {
                    imgWrapper.innerHTML = '<span style="color: #999; font-size: 12px;">加载失败</span>';
                };
                
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.checked = true;
                checkbox.style.cssText = `
                    position: absolute;
                    top: 10px;
                    left: 10px;
                    width: 20px;
                    height: 20px;
                    cursor: pointer;
                    accent-color: ${CONFIG.colors.primary};
                    z-index: 10;
                `;
                
                const info = document.createElement('div');
                info.style.cssText = `
                    font-size: 11px;
                    color: #666;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
                `;
                info.textContent = `${data.claimNo} - ${data.fileName}`;
                
                updateCardStyle = (c, checked) => {
                    if (checked) {
                        c.style.borderColor = CONFIG.colors.primary;
                        c.style.boxShadow = '0 0 0 2px ' + CONFIG.colors.primary + '40';
                    } else {
                        c.style.borderColor = '#ddd';
                        c.style.boxShadow = 'none';
                    }
                };
                
                card.onclick = (e) => {
                    if (e.target !== checkbox) {
                        checkbox.checked = !checkbox.checked;
                    }
                    updateCardStyle(card, checkbox.checked);
                    updateImageCount();
                };
                
                checkbox.onchange = () => {
                    updateCardStyle(card, checkbox.checked);
                    updateImageCount();
                };
                
                updateCardStyle(card, true);
                
                imgCheckboxes.push({ checkbox, card, data });
                
                imgWrapper.appendChild(img);
                card.appendChild(checkbox);
                card.appendChild(imgWrapper);
                card.appendChild(info);
                gridContainer.appendChild(card);
            });

            const footer = document.createElement('div');
            footer.style.cssText = `
                padding: 15px 20px;
                border-top: 1px solid #ddd;
                display: flex;
                justify-content: space-between;
                align-items: center;
                background: #f5f5f5;
            `;
            
            const countInfo = document.createElement('span');
            countInfo.style.cssText = `
                color: ${CONFIG.colors.text}; 
                font-size: 14px; 
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            `;
            countInfo.textContent = `已选择 ${imgCheckboxes.length} / ${imgCheckboxes.length} 张图片`;
            
            const footerBtns = document.createElement('div');
            footerBtns.style.cssText = 'display: flex; gap: 10px;';
            
            const cancelBtn = createButton('取消', 'default', () => {
                document.body.removeChild(overlay);
                resolve([]);
            });
            
            const confirmBtn = createButton('开始识别', 'danger', async () => {
                const selectedItems = imgCheckboxes
                    .filter(item => item.checkbox.checked)
                    .map(item => item.data);
                
                if (selectedItems.length === 0) {
                    alert('请至少选择一张发票');
                    return;
                }
                
                document.body.removeChild(overlay);
                await sendImagesToBackend(selectedItems);
                resolve([]);
            });
            confirmBtn.style.padding = '8px 30px';
            
            footerBtns.appendChild(cancelBtn);
            footerBtns.appendChild(confirmBtn);
            footer.appendChild(countInfo);
            footer.appendChild(footerBtns);

            container.appendChild(header);
            container.appendChild(gridContainer);
            container.appendChild(footer);
            overlay.appendChild(container);
            document.body.appendChild(overlay);

            const updateImageCount = () => {
                const checked = imgCheckboxes.filter(item => item.checkbox.checked).length;
                countInfo.textContent = `已选择 ${checked} / ${imgCheckboxes.length} 张图片`;
            };
        });
    }

    // ==================== 主流程 ====================
    async function main() {
        console.log('🔍 正在扫描历史报销单...');
        
        const rows = document.querySelectorAll('tr');
        const claims = [];
        
        rows.forEach(row => {
            const btn = row.querySelector('td.attachment a.legend');
            if (btn) {
                const info = getClaimInfo(row);
                info.button = btn;
                claims.push(info);
            }
        });

        // 修改提示文案
        if (claims.length === 0) {
            alert('请先切换至Paid页面，Search历史报销单');
            return;
        }

        console.log(`找到 ${claims.length} 个含附件的报销单`);

        const selectedClaims = await createClaimSelectionUI(claims);
        if (selectedClaims.length === 0) {
            console.log('用户取消选择');
            return;
        }

        showLoading('正在获取报销单发票中...');
        
        console.log(`开始识别 ${selectedClaims.length} 个报销单...`);
        
        collectedData = [];
        
        for (let i = 0; i < selectedClaims.length; i++) {
            const claim = selectedClaims[i];
            
            updateLoadingProgress(i + 1, selectedClaims.length);
            updateLoadingDetail(`正在处理: ${claim.claimNo}`);
            
            console.log(`\n[${i + 1}/${selectedClaims.length}] 识别: ${claim.claimNo}`);
            
            try {
                claim.button.click();
                await sleep(CONFIG.clickDelay);
                
                const thumbLinks = document.querySelectorAll('a.thumbnail-image');
                
                if (thumbLinks.length === 0) {
                    console.log(`  ⚠ 无图片`);
                } else {
                    thumbLinks.forEach((link, idx) => {
                        const img = link.querySelector('img');
                        if (img && img.src) {
                            const originalUrl = getOriginalUrl(img.src);
                            const thumbUrl = getThumbnailUrl(originalUrl);
                            const caption = link.closest('.thumbnail')?.querySelector('.caption p');
                            const fileName = caption?.getAttribute('title') || `image_${idx + 1}.jpg`;
                            
                            collectedData.push({
                                originalUrl,
                                thumbUrl,
                                claimNo: claim.claimNo,
                                fileName
                            });
                        }
                    });
                    console.log(`  ✓ 找到 ${thumbLinks.length} 张图片`);
                }
                
                const closeBtn = document.querySelector('button.close[data-dismiss="modal"]');
                if (closeBtn) closeBtn.click();
                else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
                
                await sleep(CONFIG.closeDelay);
                
            } catch (err) {
                console.error(`  ✗ 错误:`, err);
                const closeBtn = document.querySelector('button.close[data-dismiss="modal"]');
                if (closeBtn) closeBtn.click();
                await sleep(CONFIG.closeDelay);
            }
        }

        hideLoading();

        if (collectedData.length === 0) {
            alert('未找到任何图片附件');
            return;
        }

        console.log(`\n共识别到 ${collectedData.length} 张图片，等待用户选择...`);

        await createImageSelectionUI();
        
        console.log('流程结束');
    }

    // ==================== 插入按钮到页面 ====================
    function injectButton() {
        const newClaimBtn = document.getElementById('newClaim');
        if (!newClaimBtn) {
            console.error('未找到 New Claim 按钮');
            return;
        }

        if (document.getElementById('recognizeHistoryBtn')) {
            console.log('按钮已存在');
            return;
        }

        const recognizeBtn = document.createElement('button');
        recognizeBtn.id = 'recognizeHistoryBtn';
        recognizeBtn.textContent = '识别历史报销单发票';
        recognizeBtn.className = newClaimBtn.className;
        
        recognizeBtn.style.cssText = `
            float: right;
            width: 160px;
            margin-right: 10px;
        `;
        
        recognizeBtn.onclick = function() {
            main().catch(err => {
                console.error('脚本执行出错:', err);
                alert('执行出错: ' + err.message);
            });
        };

        if (newClaimBtn.nextSibling) {
            newClaimBtn.parentNode.insertBefore(recognizeBtn, newClaimBtn.nextSibling);
        } else {
            newClaimBtn.parentNode.appendChild(recognizeBtn);
        }
        
        console.log('✅ 已插入"识别历史报销单发票"按钮');
    }

    injectButton();
})();

import React, { useEffect, useRef, useState } from 'react';
import Split from 'react-split';
import { useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import './ExperimentWorkspace.css';

const API_BASE_URL = process.env.REACT_APP_API_URL || '';

function isPdfDocument(doc) {
    const fileName = String(doc?.fileName || '').toLowerCase();
    const fileType = String(doc?.fileType || '').toLowerCase();
    return fileName.endsWith('.pdf') || fileType === 'application/pdf';
}

function isPptxDocument(doc) {
    const fileName = String(doc?.fileName || '').toLowerCase();
    const fileType = String(doc?.fileType || '').toLowerCase();
    return (
        fileName.endsWith('.pptx')
        || fileType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    );
}

function isPptDocument(doc) {
    const fileName = String(doc?.fileName || '').toLowerCase();
    const fileType = String(doc?.fileType || '').toLowerCase();
    return fileName.endsWith('.ppt') || fileType === 'application/vnd.ms-powerpoint';
}

function getAbsoluteUri(uri) {
    if (!uri) {
        return uri;
    }
    if (uri.startsWith('http://') || uri.startsWith('https://')) {
        return uri;
    }
    return `${window.location.origin}${uri}`;
}

function UnsupportedPreview({ uri, fileName }) {
    return (
        <div className="no-preview">
            <div className="file-icon">📄</div>
            <h3>{fileName}</h3>
            <p>该文件暂不支持在线预览，请下载查看。</p>
            <a href={uri} className="download-btn" download>
                下载查看
            </a>
        </div>
    );
}

function PptxPreview({ uri, fileName }) {
    const hostRef = useRef(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        const hostElement = hostRef.current;

        const renderPptx = async () => {
            setLoading(true);
            setError('');

            if (!hostElement) {
                return;
            }
            hostElement.innerHTML = '';

            try {
                const [{ init }, response] = await Promise.all([
                    import('pptx-preview'),
                    axios.get(uri, { responseType: 'arraybuffer' })
                ]);

                if (cancelled) {
                    return;
                }

                const width = Math.max(hostElement.clientWidth - 24, 640);
                const height = Math.max(Math.round(width * 9 / 16), 360);
                const previewer = init(hostElement, { width, height });
                await previewer.preview(response.data);
            } catch (previewError) {
                console.error('Failed to preview pptx:', previewError);
                if (!cancelled) {
                    setError('PPTX 预览失败，请下载查看。');
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        renderPptx();

        return () => {
            cancelled = true;
            if (hostElement) {
                hostElement.innerHTML = '';
            }
        };
    }, [uri]);

    if (error) {
        return (
            <div className="no-preview">
                <div className="file-icon">📊</div>
                <h3>{fileName}</h3>
                <p>{error}</p>
                <a href={uri} className="download-btn" download>
                    下载查看
                </a>
            </div>
        );
    }

    return (
        <div className="ppt-preview-wrapper">
            {loading ? <div className="loading-pane">正在加载课件...</div> : null}
            <div ref={hostRef} className="ppt-preview-host" style={{ display: loading ? 'none' : 'block' }} />
        </div>
    );
}

function OfficePptPreview({ uri, fileName }) {
    const absoluteUri = getAbsoluteUri(uri);
    const officeEmbedUri = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(absoluteUri)}`;

    return (
        <div className="ppt-preview-wrapper">
            <iframe
                src={officeEmbedUri}
                title={fileName}
                className="ppt-office-iframe"
                frameBorder="0"
            />
            <div className="ppt-preview-tip">
                若预览失败，请直接下载查看。
                <a href={uri} download>下载文件</a>
            </div>
        </div>
    );
}

function ExperimentWorkspace() {
    const { experimentId } = useParams();
    const navigate = useNavigate();
    const [experiment, setExperiment] = useState(null);
    const [docs, setDocs] = useState([]);
    const [activeDocIndex, setActiveDocIndex] = useState(0);
    const [, setStudentExp] = useState(null);
    const [jupyterUrl, setJupyterUrl] = useState('');
    const username = localStorage.getItem('username');

    useEffect(() => {
        if (!username) {
            alert('请先登录');
            navigate('/');
            return;
        }
        loadData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [experimentId, username]);

    const loadData = async () => {
        try {
            const expRes = await axios.get(`${API_BASE_URL}/api/experiments/${experimentId}`);
            setExperiment(expRes.data);

            const attRes = await axios.get(`${API_BASE_URL}/api/experiments/${experimentId}/attachments`);
            const fetchedAttachments = attRes.data || [];

            if (fetchedAttachments.length > 0) {
                const formattedDocs = fetchedAttachments.map((att) => ({
                    uri: `/api/attachments/${att.id}/download`,
                    fileName: att.filename,
                    fileType: att.content_type,
                    blobUri: null
                }));

                setDocs(formattedDocs);
                setActiveDocIndex(0);

                formattedDocs.forEach(async (doc, index) => {
                    if (isPdfDocument(doc)) {
                        try {
                            const response = await axios.get(doc.uri, { responseType: 'blob' });
                            const blobUrl = URL.createObjectURL(response.data);
                            setDocs((prevDocs) => {
                                const nextDocs = [...prevDocs];
                                if (nextDocs[index]) {
                                    nextDocs[index] = { ...nextDocs[index], blobUri: blobUrl };
                                }
                                return nextDocs;
                            });
                        } catch (blobErr) {
                            console.error('Failed to fetch PDF blob:', blobErr);
                        }
                    }
                });
            } else {
                setDocs([]);
                setActiveDocIndex(0);
            }

            const startRes = await axios.post(
                `${API_BASE_URL}/api/student-experiments/start/${experimentId}`,
                null,
                { params: { student_id: username } }
            );
            setJupyterUrl(startRes.data.jupyter_url);

            if (startRes.data.student_experiment_id) {
                try {
                    const detailRes = await axios.get(
                        `${API_BASE_URL}/api/student-experiments/${startRes.data.student_experiment_id}`
                    );
                    setStudentExp(detailRes.data);
                } catch (detailErr) {
                    console.warn('Failed to load student experiment detail:', detailErr);
                }
            }
        } catch (error) {
            console.error('Failed to load workspace data:', error);
            alert('加载实验数据失败');
        }
    };

    return (
        <div className="workspace-container">
            <div className="workspace-header">
                <button onClick={() => navigate('/')} className="back-btn">← 返回</button>
                <h2>{experiment?.title}</h2>
                <div className="workspace-info">
                    <span>{username}</span>
                </div>
            </div>

            <Split
                className="workspace-split"
                sizes={[40, 60]}
                minSize={300}
                expandToMin={false}
                gutterSize={10}
                gutterAlign="center"
                snapOffset={30}
                dragInterval={1}
                direction="horizontal"
                cursor="col-resize"
            >
                <div className="left-pane">
                    {docs.length > 0 ? (
                        <div className="doc-container" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                            {docs.length > 1 ? (
                                <div className="doc-tabs">
                                    {docs.map((doc, index) => (
                                        <button
                                            key={doc.uri}
                                            className={`doc-tab-btn ${index === activeDocIndex ? 'active' : ''}`}
                                            onClick={() => setActiveDocIndex(index)}
                                        >
                                            {doc.fileName}
                                        </button>
                                    ))}
                                </div>
                            ) : null}

                            {docs.map((doc, index) => (
                                <div key={doc.uri} style={{ height: '100%', display: index === activeDocIndex ? 'block' : 'none' }}>
                                    {isPdfDocument(doc) ? (
                                        doc.blobUri ? (
                                            <iframe
                                                src={doc.blobUri}
                                                title={doc.fileName}
                                                style={{ width: '100%', height: '100%', border: 'none' }}
                                            />
                                        ) : (
                                            <div className="loading-pane">正在加载文档...</div>
                                        )
                                    ) : isPptxDocument(doc) ? (
                                        <PptxPreview uri={doc.uri} fileName={doc.fileName} />
                                    ) : isPptDocument(doc) ? (
                                        <OfficePptPreview uri={doc.uri} fileName={doc.fileName} />
                                    ) : (
                                        <UnsupportedPreview uri={doc.uri} fileName={doc.fileName} />
                                    )}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="no-doc">
                            <h3>实验指导书</h3>
                            <p>本实验暂时没有附件资料。</p>
                            {experiment?.description ? (
                                <div className="text-description">
                                    <h4>描述：</h4>
                                    <p>{experiment.description}</p>
                                </div>
                            ) : null}
                        </div>
                    )}
                </div>

                <div className="right-pane">
                    {jupyterUrl ? (
                        <iframe
                            src={jupyterUrl}
                            title="JupyterLab"
                            className="jupyter-iframe"
                            allow="clipboard-read; clipboard-write"
                        />
                    ) : (
                        <div className="loading-pane">正在加载实验环境...</div>
                    )}
                </div>
            </Split>
        </div>
    );
}

export default ExperimentWorkspace;

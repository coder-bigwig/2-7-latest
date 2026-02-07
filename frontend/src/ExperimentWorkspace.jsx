import React, { useState, useEffect } from 'react';
import Split from 'react-split';
// import DocViewer, { DocViewerRenderers } from "react-doc-viewer";
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import './ExperimentWorkspace.css';

const API_BASE_URL = process.env.REACT_APP_API_URL || ''; // Default to relative path for Nginx proxy

function ExperimentWorkspace() {
    const { experimentId } = useParams();
    const navigate = useNavigate();
    const [experiment, setExperiment] = useState(null);
    const [attachments, setAttachments] = useState([]);
    const [docs, setDocs] = useState([]);
    const [studentExp, setStudentExp] = useState(null);
    const [jupyterUrl, setJupyterUrl] = useState('');
    const [username, setUsername] = useState(localStorage.getItem('username'));

    useEffect(() => {
        if (!username) {
            alert('请先登录');
            navigate('/');
            return;
        }
        loadData();
    }, [experimentId, username]);

    const loadData = async () => {
        try {
            // 1. Get Experiment Details
            const expRes = await axios.get(`${API_BASE_URL}/api/experiments/${experimentId}`);
            setExperiment(expRes.data);

            // 2. Get Attachments
            const attRes = await axios.get(`${API_BASE_URL}/api/experiments/${experimentId}/attachments`);
            const fetchedAttachments = attRes.data;
            setAttachments(fetchedAttachments);

            if (fetchedAttachments.length > 0) {
                // Convert to DocViewer format
                const formattedDocs = fetchedAttachments.map(att => {
                    const downloadUrl = `/api/attachments/${att.id}/download`;
                    return {
                        uri: downloadUrl,
                        fileName: att.filename,
                        fileType: att.content_type,
                        blobUri: null // Initialize
                    };
                });
                setDocs(formattedDocs);

                // Pre-fetch PDFs as Blobs to avoid iframe loading issues
                formattedDocs.forEach(async (doc, index) => {
                    if (doc.fileName.toLowerCase().endsWith('.pdf')) {
                        try {
                            const response = await axios.get(doc.uri, { responseType: 'blob' });
                            const blobUrl = URL.createObjectURL(response.data);
                            setDocs(prevDocs => {
                                const newDocs = [...prevDocs];
                                if (newDocs[index]) {
                                    newDocs[index] = { ...newDocs[index], blobUri: blobUrl };
                                }
                                return newDocs;
                            });
                        } catch (err) {
                            console.error("Failed to fetch PDF blob:", err);
                        }
                    }
                });
            }

            // 3. Get or Start Student Experiment to get Jupyter URL
            // We need to find the student experiment ID.
            // Simplified: We assume the user might have already started it, or we try to start it again (idempotent-ish in backend logic hopefully, or we just need the URL)

            // Check existing experiments first to avoid creating new duplicates if logic is strictly "create new"
            const myExpsRes = await axios.get(`${API_BASE_URL}/api/student-experiments/my-experiments/${username}`);
            const existingExp = myExpsRes.data.find(e => e.experiment_id === experimentId);

            if (existingExp) {
                setStudentExp(existingExp);
                // Construct URL. Ideally backend returns this, but let's reconstruct or call start again if safe.
                // Calling start is usually safe to get the URL back.
                const startRes = await axios.post(
                    `${API_BASE_URL}/api/student-experiments/start/${experimentId}`,
                    null,
                    { params: { student_id: username } }
                );
                setJupyterUrl(startRes.data.jupyter_url);
            } else {
                // Not started yet, auto start
                const startRes = await axios.post(
                    `${API_BASE_URL}/api/student-experiments/start/${experimentId}`,
                    null,
                    { params: { student_id: username } }
                );
                setJupyterUrl(startRes.data.jupyter_url);

                // Refresh to get the ID
                const myExpsRes2 = await axios.get(`${API_BASE_URL}/api/student-experiments/my-experiments/${username}`);
                const existingExp2 = myExpsRes2.data.find(e => e.experiment_id === experimentId);
                setStudentExp(existingExp2);
            }

        } catch (error) {
            console.error('Failed to load workspace data:', error);
            alert('加载实验数据失败');
        }
    };

    const handleBack = () => {
        navigate('/');
    };

    return (
        <div className="workspace-container">
            <div className="workspace-header">
                <button onClick={handleBack} className="back-btn">← 返回</button>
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
                            {/* 文件切换 tab (如果有多个文件) */}
                            {docs.length > 1 && (
                                <div className="doc-tabs">
                                    {docs.map((doc, index) => (
                                        <button
                                            key={index}
                                            className="doc-tab-btn"
                                            onClick={() => {/* 简单处理，目前默认只显示第一个 */ }}
                                        >
                                            {doc.fileName}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* 文档内容查看器 */}
                            {docs.map((doc, index) => (
                                <div key={index} style={{ height: '100%', display: index === 0 ? 'block' : 'none' }}>
                                    {doc.fileName.toLowerCase().endsWith('.pdf') ? (
                                        doc.blobUri ? (
                                            <iframe
                                                src={doc.blobUri}
                                                title={doc.fileName}
                                                style={{ width: '100%', height: '100%', border: 'none' }}
                                            />
                                        ) : (
                                            <div className="loading-pane">正在加载文档...</div>
                                        )
                                    ) : (
                                        <div className="no-preview">
                                            <div className="file-icon">📄</div>
                                            <h3>{doc.fileName}</h3>
                                            <p>此文件格式暂不支持在线预览</p>
                                            <a href={doc.uri} className="download-btn" download>
                                                下载查看
                                            </a>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="no-doc">
                            <h3>实验指导书</h3>
                            <p>本实验暂无附件指导书。</p>
                            {experiment?.description && (
                                <div className="text-description">
                                    <h4>描述：</h4>
                                    <p>{experiment.description}</p>
                                </div>
                            )}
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

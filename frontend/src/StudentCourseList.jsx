// StudentCourseList.jsx - 学生课程选择界面（带状态显示）
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import './StudentCourseList.css';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:8001';

function StudentCourseList({ username }) {
    const navigate = useNavigate();
    const [coursesWithStatus, setCoursesWithStatus] = useState([]);
    const [loading, setLoading] = useState(true);
    const [pdfFiles, setPdfFiles] = useState({});

    useEffect(() => {
        loadCoursesWithStatus();
    }, []);

    const loadCoursesWithStatus = async () => {
        try {
            const res = await axios.get(
                `${API_BASE_URL}/api/student/courses-with-status?student_id=${username}`
            );
            setCoursesWithStatus(res.data);
            setLoading(false);
        } catch (error) {
            console.error('加载课程失败:', error);
            setLoading(false);
        }
    };

    const startOrContinueCourse = async (courseData) => {
        try {
            // 如果已有记录，继续；否则启动新的
            if (courseData.student_exp_id) {
                // 已有记录，进入工作区（会自动处理URL）
                navigate(`/workspace/${courseData.course.id}`);
            } else {
                // 首次启动，先调用API创建记录，然后跳转
                await axios.post(
                    `${API_BASE_URL}/api/student-experiments/start/${courseData.course.id}?student_id=${username}`
                );
                // 跳转到工作区
                navigate(`/workspace/${courseData.course.id}`);
            }
        } catch (error) {
            console.error('启动失败:', error);
            alert('启动失败，请重试');
        }
    };

    const handlePdfFileChange = (studentExpId, file) => {
        setPdfFiles(prev => ({
            ...prev,
            [studentExpId]: file || null
        }));
    };

    // Submit notebook first, then optionally upload report PDF.
    const submitExperiment = async (studentExpId) => {
        if (!window.confirm('确认提交实验吗？请确保您已在JupyterLab中保存了文件。可附带PDF实验报告。')) {
            return;
        }

        try {
            await axios.post(
                `${API_BASE_URL}/api/student-experiments/${studentExpId}/submit`,
                { notebook_content: '' }  // Backend will read from file
            );
            const selectedPdf = pdfFiles[studentExpId];
            if (selectedPdf) {
                const formData = new FormData();
                formData.append('file', selectedPdf);
                await axios.post(
                    `${API_BASE_URL}/api/student-experiments/${studentExpId}/pdf`,
                    formData,
                    { headers: { 'Content-Type': 'multipart/form-data' } }
                );
            }

            setPdfFiles(prev => {
                const next = { ...prev };
                delete next[studentExpId];
                return next;
            });
            alert(selectedPdf ? '实验和PDF已提交成功！' : '实验已提交成功！');
            loadCoursesWithStatus();
        } catch (error) {
            console.error('提交失败:', error);
            alert('提交失败，请重试: ' + (error.response?.data?.detail || error.message));
        }
    };

    const getStatusBadge = (status) => {
        const badges = {
            '未开始': { text: '未开始', color: '#909399', icon: '' },
            '进行中': { text: '进行中', color: '#faad14', icon: '' },
            '已提交': { text: '已提交', color: '#52c41a', icon: '' },
            '已评分': { text: '已评分', color: '#1890ff', icon: '' }
        };
        return badges[status] || badges['未开始'];
    };

    if (loading) {
        return <div className="student-loading">加载中...</div>;
    }

    return (
        <div className="student-course-list">
            <header className="student-header">
                <h1>我的课程</h1>
                <div className="student-info">
                    <span>{username}</span>
                    <button onClick={() => {
                        localStorage.clear(); // 清除所有缓存，包括 username, userRole, isLoggedIn
                        window.location.reload();
                    }}>退出</button>
                </div>
            </header>

            <main className="student-main">
                {coursesWithStatus.length === 0 ? (
                    <div className="empty-state">
                        <p>暂无可用课程</p>
                    </div>
                ) : (
                    <div className="course-grid">
                        {coursesWithStatus.map(item => {
                            const badge = getStatusBadge(item.status);
                            const isIncomplete = item.status === '未开始' || item.status === '进行中';

                            return (
                                <div key={item.course.id} className={`course-card ${isIncomplete ? 'incomplete' : ''}`}>
                                    <div className="course-difficulty" style={{
                                        backgroundColor:
                                            item.course.difficulty === '初级' ? '#52c41a' :
                                                item.course.difficulty === '中级' ? '#faad14' : '#f5222d'
                                    }}>
                                        {item.course.difficulty}
                                    </div>

                                    {isIncomplete && (
                                        <div className="reminder-badge" title="待完成">
                                        </div>
                                    )}

                                    <h3>{item.course.title}</h3>
                                    <p>{item.course.description}</p>

                                    <div className="course-meta">
                                        <div className="course-tags">
                                            {item.course.tags.map(tag => (
                                                <span key={tag} className="tag">{tag}</span>
                                            ))}
                                        </div>
                                        <div className="status-badge" style={{ backgroundColor: badge.color }}>
                                            {badge.text}
                                        </div>
                                    </div>

                                    {/* Attachment Section */}
                                    <ViewAttachments
                                        courseId={item.course.id}
                                        API_BASE_URL={API_BASE_URL}
                                    />


                                    {item.score !== null && (
                                        <div className="score-display">
                                            得分: {item.score}分
                                        </div>
                                    )}

                                    <button
                                        className="start-btn"
                                        onClick={() => startOrContinueCourse(item)}
                                    >
                                        {item.status === '未开始' ? '开始学习' : '进入 JupyterLab'}
                                    </button>

                                    {item.status === '进行中' && (
                                        <>
                                            <div className="pdf-upload-panel">
                                                <label className="pdf-upload-label">
                                                    实验报告PDF（可选）
                                                </label>
                                                <input
                                                    type="file"
                                                    accept=".pdf,application/pdf"
                                                    onChange={(e) => handlePdfFileChange(item.student_exp_id, e.target.files?.[0])}
                                                />
                                                {pdfFiles[item.student_exp_id] && (
                                                    <div className="pdf-file-name">
                                                        已选文件: {pdfFiles[item.student_exp_id].name}
                                                    </div>
                                                )}
                                            </div>
                                            <button
                                                className="start-btn"
                                                style={{ marginTop: '8px', backgroundColor: '#52c41a' }}
                                                onClick={() => submitExperiment(item.student_exp_id)}
                                            >
                                                提交作业（含PDF）
                                            </button>
                                        </>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </main>
        </div>
    );
}

// Sub-component for viewing attachments
function ViewAttachments({ courseId, API_BASE_URL }) {
    const [attachments, setAttachments] = useState([]);
    const [showList, setShowList] = useState(false);

    const loadAttachments = async () => {
        if (showList) {
            setShowList(false);
            return;
        }
        try {
            const res = await axios.get(`${API_BASE_URL}/api/experiments/${courseId}/attachments`);
            setAttachments(res.data);
            setShowList(true);
        } catch (error) {
            console.error('Failed to load attachments', error);
        }
    };

    const handleDownload = (att) => {
        window.open(`${API_BASE_URL}/api/attachments/${att.id}/download`, '_blank');
    };

    return (
        <div className="course-attachments" style={{ marginTop: '10px', fontSize: '0.9em' }}>
            <button
                onClick={loadAttachments}
                className="btn-link"
                style={{
                    background: 'none',
                    border: 'none',
                    color: '#1890ff',
                    cursor: 'pointer',
                    padding: 0,
                    textDecoration: 'underline'
                }}
            >
                {showList ? '隐藏附件' : '查看附件 (资料/报告)'}
            </button>

            {showList && (
                <div style={{ marginTop: '5px', padding: '5px', background: '#f5f5f5', borderRadius: '4px' }}>
                    {attachments.length === 0 ? (
                        <div style={{ color: '#999' }}>无附件</div>
                    ) : (
                        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                            {attachments.map(att => (
                                <li key={att.id} style={{ marginBottom: '5px', display: 'flex', alignItems: 'center' }}>
                                    <span style={{ marginRight: '10px' }}>📄 {att.filename}</span>
                                    <button
                                        onClick={() => handleDownload(att)}
                                        style={{
                                            padding: '2px 8px',
                                            fontSize: '0.8em',
                                            cursor: 'pointer',
                                            borderRadius: '4px',
                                            border: '1px solid #d9d9d9'
                                        }}
                                    >
                                        下载
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}

export default StudentCourseList;

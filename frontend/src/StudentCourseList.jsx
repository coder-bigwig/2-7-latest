import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import ResourcePreviewContent from './ResourcePreviewContent';
import './StudentCourseList.css';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:8001';

const TEXT = {
    platformTitle: '\u798f\u5dde\u7406\u5de5\u5b66\u9662\u4eba\u5de5\u667a\u80fd\u6559\u5b66\u5b9e\u9a8c\u4e91\u5e73\u53f0',
    platformSubTitle: 'FUZHOU INSTITUTE OF TECHNOLOGY \u00B7 AI TEACHING EXPERIMENT CLOUD PLATFORM',
    logout: '\u9000\u51fa',
    namePrefix: '\u59d3\u540d',
    classPrefix: '\u73ed\u7ea7',
    studentIdPrefix: '\u5b66\u53f7',
    unknownClass: '\u672a\u7ed1\u5b9a\u73ed\u7ea7',
    moduleLabel: '\u5b9e\u9a8c\u5e93',
    resourceModuleLabel: '\u5e73\u53f0\u8d44\u6e90',
    sidebarTitle: '\u6a21\u5757',
    breadcrumbCurrent: '\u673a\u5668\u5b66\u4e60-\u57fa\u7840',
    resourceBreadcrumbCurrent: '\u6559\u5b66\u4e0e\u5b9e\u9a8c\u8d44\u6e90',
    allCourses: '\u5168\u90e8\u5b9e\u9a8c',
    loading: '\u6b63\u5728\u52a0\u8f7d\u5b9e\u9a8c\u5217\u8868...',
    empty: '\u5f53\u524d\u5206\u7c7b\u6682\u65e0\u5b9e\u9a8c',
    noDescription: '\u6682\u65e0\u63cf\u8ff0',
    openExperiment: '\u6253\u5f00\u5b9e\u9a8c',
    uploadPdf: '\u5b9e\u9a8c\u62a5\u544a PDF\uff08\u53ef\u9009\uff09',
    submitHomework: '\u63d0\u4ea4\u4f5c\u4e1a',
    confirmSubmit: '\u786e\u8ba4\u63d0\u4ea4\u5b9e\u9a8c\u5417\uff1f\u63d0\u4ea4\u524d\u8bf7\u5148\u5728 JupyterLab \u4fdd\u5b58\u597d\u6587\u4ef6\u3002',
    submitSuccess: '\u5b9e\u9a8c\u63d0\u4ea4\u6210\u529f\u3002',
    submitSuccessWithPdf: '\u5b9e\u9a8c\u548c PDF \u62a5\u544a\u5df2\u63d0\u4ea4\u3002',
    loadError: '\u52a0\u8f7d\u5b9e\u9a8c\u5217\u8868\u5931\u8d25\uff0c\u8bf7\u5237\u65b0\u91cd\u8bd5\u3002',
    startError: '\u542f\u52a8\u5b9e\u9a8c\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5\u3002',
    submitErrorPrefix: '\u63d0\u4ea4\u5931\u8d25: ',
    scorePrefix: '\u5f97\u5206\uff1a',
    viewAttachment: '\u67e5\u770b\u9644\u4ef6',
    hideAttachment: '\u9690\u85cf\u9644\u4ef6',
    noAttachment: '\u6682\u65e0\u9644\u4ef6',
    download: '\u4e0b\u8f7d',
    resourceNamePlaceholder: '\u8bf7\u8f93\u5165\u540d\u79f0',
    resourceTypePlaceholder: '\u8bf7\u9009\u62e9\u7c7b\u578b',
    resourceSearch: '\u641c\u7d22',
    resourceTotalPrefix: '\u5e73\u53f0\u8d44\u6e90\u6587\u4ef6\u5171',
    resourceTotalSuffix: '\u4e2a',
    resourceLoading: '\u6b63\u5728\u52a0\u8f7d\u8d44\u6e90\u5217\u8868...',
    resourceEmpty: '\u6682\u65e0\u53ef\u7528\u8d44\u6e90',
    resourceLoadError: '\u52a0\u8f7d\u8d44\u6e90\u5931\u8d25\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002',
    resourceDetailError: '\u52a0\u8f7d\u8d44\u6e90\u8be6\u60c5\u5931\u8d25',
    resourceFileName: '\u6587\u4ef6\u540d',
    resourceFileType: '\u7c7b\u578b',
    resourceCreatedAt: '\u521b\u5efa\u65f6\u95f4',
    operation: '\u64cd\u4f5c',
    detail: '\u8be6\u60c5',
    close: '\u5173\u95ed',
    unsupportedPreview: '\u5f53\u524d\u6587\u4ef6\u7c7b\u578b\u4e0d\u652f\u6301\u5728\u7ebf\u9884\u89c8\uff0c\u8bf7\u4e0b\u8f7d\u67e5\u770b\u3002',
    noPreviewContent: '\u6682\u65e0\u53ef\u9884\u89c8\u5185\u5bb9',
    statusNotStarted: '\u672a\u5f00\u59cb',
    statusInProgress: '\u8fdb\u884c\u4e2d',
    statusSubmitted: '\u5df2\u63d0\u4ea4',
    statusGraded: '\u5df2\u8bc4\u5206'
};

const RESOURCE_TYPE_OPTIONS = [
    { value: '', label: '\u8bf7\u9009\u62e9\u7c7b\u578b' },
    { value: 'pdf', label: 'pdf' },
    { value: 'doc', label: 'doc' },
    { value: 'docx', label: 'docx' },
    { value: 'xls', label: 'xls' },
    { value: 'xlsx', label: 'xlsx' },
    { value: 'md', label: 'md' },
    { value: 'txt', label: 'txt' }
];

function formatDateTime(value) {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
}

function normalizeStatus(item) {
    if (item?.score !== null && item?.score !== undefined) {
        return 'graded';
    }
    if (item?.submit_time) {
        return 'submitted';
    }
    if (item?.student_exp_id) {
        return 'in-progress';
    }

    const rawStatus = String(item?.status || '').toLowerCase();
    if (rawStatus.includes('graded')) {
        return 'graded';
    }
    if (rawStatus.includes('submit')) {
        return 'submitted';
    }
    if (rawStatus.includes('progress')) {
        return 'in-progress';
    }
    return 'not-started';
}

function getStatusMeta(item) {
    const key = normalizeStatus(item);
    const map = {
        'not-started': { text: TEXT.statusNotStarted, className: 'status-not-started' },
        'in-progress': { text: TEXT.statusInProgress, className: 'status-in-progress' },
        submitted: { text: TEXT.statusSubmitted, className: 'status-submitted' },
        graded: { text: TEXT.statusGraded, className: 'status-graded' }
    };

    return { key, ...(map[key] || map['not-started']) };
}

function StudentCourseList({ username }) {
    const navigate = useNavigate();
    const [coursesWithStatus, setCoursesWithStatus] = useState([]);
    const [loading, setLoading] = useState(true);
    const [pdfFiles, setPdfFiles] = useState({});
    const [activeModule, setActiveModule] = useState('courses');
    const [activeCategory, setActiveCategory] = useState(TEXT.allCourses);
    const [profile, setProfile] = useState(() => ({
        real_name: localStorage.getItem('real_name') || '',
        class_name: localStorage.getItem('class_name') || '',
        student_id: localStorage.getItem('student_id') || username || ''
    }));
    const realName = profile.real_name || username || '';
    const studentClass = profile.class_name || '';
    const studentId = profile.student_id || username || '';
    const classDisplay = studentClass || TEXT.unknownClass;
    const moduleLabel = activeModule === 'courses' ? TEXT.moduleLabel : TEXT.resourceModuleLabel;
    const breadcrumbLabel = activeModule === 'courses' ? TEXT.breadcrumbCurrent : TEXT.resourceBreadcrumbCurrent;

    useEffect(() => {
        loadCoursesWithStatus();
        loadStudentProfileIfNeeded();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const categories = useMemo(() => {
        const values = new Set();
        coursesWithStatus.forEach((item) => {
            if (item?.course?.tags?.length) {
                values.add(item.course.tags[0]);
            } else if (item?.course?.difficulty) {
                values.add(item.course.difficulty);
            }
        });
        return [TEXT.allCourses, ...Array.from(values)];
    }, [coursesWithStatus]);

    const filteredCourses = useMemo(() => {
        if (activeCategory === TEXT.allCourses) {
            return coursesWithStatus;
        }

        return coursesWithStatus.filter((item) => {
            const tags = item?.course?.tags || [];
            if (tags.includes(activeCategory)) {
                return true;
            }
            return item?.course?.difficulty === activeCategory;
        });
    }, [activeCategory, coursesWithStatus]);

    const loadCoursesWithStatus = async () => {
        setLoading(true);
        try {
            const response = await axios.get(
                `${API_BASE_URL}/api/student/courses-with-status?student_id=${username}`
            );
            setCoursesWithStatus(response.data || []);
        } catch (error) {
            console.error('Failed to load courses:', error);
            alert(TEXT.loadError);
        } finally {
            setLoading(false);
        }
    };

    const loadStudentProfileIfNeeded = async () => {
        if (!username) {
            return;
        }
        if (profile.real_name && profile.class_name) {
            return;
        }
        try {
            const response = await axios.get(
                `${API_BASE_URL}/api/student/profile?student_id=${username}`
            );
            const data = response.data || {};
            const nextProfile = {
                real_name: data.real_name || '',
                class_name: data.class_name || '',
                student_id: data.student_id || username
            };
            setProfile(nextProfile);
            if (nextProfile.real_name) {
                localStorage.setItem('real_name', nextProfile.real_name);
            }
            if (nextProfile.class_name) {
                localStorage.setItem('class_name', nextProfile.class_name);
            }
            if (nextProfile.student_id) {
                localStorage.setItem('student_id', nextProfile.student_id);
            }
        } catch (error) {
            console.error('Failed to load student profile:', error);
        }
    };

    const startOrContinueCourse = async (courseData) => {
        try {
            if (!courseData.student_exp_id) {
                await axios.post(
                    `${API_BASE_URL}/api/student-experiments/start/${courseData.course.id}?student_id=${username}`
                );
            }
            navigate(`/workspace/${courseData.course.id}`);
        } catch (error) {
            console.error('Failed to start experiment:', error);
            alert(TEXT.startError);
        }
    };

    const handlePdfFileChange = (studentExpId, file) => {
        setPdfFiles((prev) => ({
            ...prev,
            [studentExpId]: file || null
        }));
    };

    const submitExperiment = async (studentExpId) => {
        if (!window.confirm(TEXT.confirmSubmit)) {
            return;
        }

        try {
            await axios.post(
                `${API_BASE_URL}/api/student-experiments/${studentExpId}/submit`,
                { notebook_content: '' }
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

            setPdfFiles((prev) => {
                const next = { ...prev };
                delete next[studentExpId];
                return next;
            });

            alert(selectedPdf ? TEXT.submitSuccessWithPdf : TEXT.submitSuccess);
            loadCoursesWithStatus();
        } catch (error) {
            console.error('Submit failed:', error);
            alert(`${TEXT.submitErrorPrefix}${error.response?.data?.detail || error.message}`);
        }
    };

    const handleLogout = () => {
        localStorage.clear();
        window.location.reload();
    };

    return (
        <div className="lab-page-shell">
            <header className="lab-topbar">
                <div className="lab-brand-block">
                    <div className="lab-brand-text">
                        <h1>{TEXT.platformTitle}</h1>
                        <p>{TEXT.platformSubTitle}</p>
                    </div>
                </div>

                <div className="lab-user-block">
                    <span className="lab-user-avatar">{(realName || username || 'U').slice(0, 1).toUpperCase()}</span>
                    <div className="lab-user-text">
                        <span className="lab-user-name">{`${TEXT.namePrefix}\uff1a${realName || username}`}</span>
                        <span className="lab-user-meta">{`${TEXT.classPrefix}\uff1a${classDisplay}  ${TEXT.studentIdPrefix}\uff1a${studentId}`}</span>
                    </div>
                    <button type="button" className="lab-logout-btn" onClick={handleLogout}>
                        {TEXT.logout}
                    </button>
                </div>
            </header>

            <div className="lab-main-layout">
                <aside className="lab-sidebar">
                    <div className="lab-sidebar-title">{TEXT.sidebarTitle}</div>
                    <button
                        type="button"
                        className={`lab-menu-item ${activeModule === 'courses' ? 'active' : ''}`}
                        onClick={() => setActiveModule('courses')}
                        aria-current={activeModule === 'courses' ? 'page' : undefined}
                    >
                        <span className="lab-menu-icon">
                            <LabModuleIcon />
                        </span>
                        <span>{TEXT.moduleLabel}</span>
                    </button>
                    <button
                        type="button"
                        className={`lab-menu-item ${activeModule === 'resources' ? 'active' : ''}`}
                        onClick={() => setActiveModule('resources')}
                        aria-current={activeModule === 'resources' ? 'page' : undefined}
                    >
                        <span className="lab-menu-icon">
                            <ResourceModuleIcon />
                        </span>
                        <span>{TEXT.resourceModuleLabel}</span>
                    </button>
                </aside>

                <section className="lab-content-panel">
                    <div className="lab-breadcrumb">
                        {moduleLabel} / <strong>{breadcrumbLabel}</strong>
                    </div>
                    {activeModule === 'courses' ? (
                        <>
                            <div className="lab-category-row">
                                {categories.map((category) => (
                                    <button
                                        key={category}
                                        type="button"
                                        className={`lab-category-btn ${activeCategory === category ? 'active' : ''}`}
                                        onClick={() => setActiveCategory(category)}
                                    >
                                        {category}
                                    </button>
                                ))}
                            </div>

                            {loading ? (
                                <div className="lab-loading">{TEXT.loading}</div>
                            ) : filteredCourses.length === 0 ? (
                                <div className="lab-empty">{TEXT.empty}</div>
                            ) : (
                                <div className="lab-card-grid">
                                    {filteredCourses.map((item) => {
                                        const statusMeta = getStatusMeta(item);
                                        const canSubmit = statusMeta.key === 'in-progress' && !!item.student_exp_id;

                                        return (
                                            <article className="lab-course-card" key={item.course.id}>
                                                <div className="lab-python-logo" aria-hidden>
                                                    <span>Py</span>
                                                </div>

                                                <h3>{item.course.title}</h3>
                                                <div className={`lab-status-badge ${statusMeta.className}`}>
                                                    {statusMeta.text}
                                                </div>

                                                <p className="lab-course-desc">{item.course.description || TEXT.noDescription}</p>

                                                <div className="lab-chip-row">
                                                    {(item.course.tags || []).map((tag) => (
                                                        <span key={tag} className="lab-chip">{tag}</span>
                                                    ))}
                                                </div>

                                                <AttachmentPanel courseId={item.course.id} />

                                                {item.score !== null && item.score !== undefined ? (
                                                    <div className="lab-score-box">{`${TEXT.scorePrefix}${item.score}`}</div>
                                                ) : null}

                                                <button
                                                    type="button"
                                                    className="lab-open-btn"
                                                    onClick={() => startOrContinueCourse(item)}
                                                >
                                                    {TEXT.openExperiment}
                                                </button>

                                                {canSubmit ? (
                                                    <div className="lab-submit-panel">
                                                        <label htmlFor={`pdf-${item.student_exp_id}`}>{TEXT.uploadPdf}</label>
                                                        <input
                                                            id={`pdf-${item.student_exp_id}`}
                                                            type="file"
                                                            accept=".pdf,application/pdf"
                                                            onChange={(e) => handlePdfFileChange(item.student_exp_id, e.target.files?.[0])}
                                                        />
                                                        {pdfFiles[item.student_exp_id] ? (
                                                            <p className="lab-pdf-name">{pdfFiles[item.student_exp_id].name}</p>
                                                        ) : null}
                                                        <button
                                                            type="button"
                                                            className="lab-submit-btn"
                                                            onClick={() => submitExperiment(item.student_exp_id)}
                                                        >
                                                            {TEXT.submitHomework}
                                                        </button>
                                                    </div>
                                                ) : null}
                                            </article>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    ) : (
                        <StudentResourcePanel username={username} />
                    )}
                </section>
            </div>
        </div>
    );
}

function AttachmentPanel({ courseId }) {
    const [attachments, setAttachments] = useState([]);
    const [showList, setShowList] = useState(false);

    const loadAttachments = async () => {
        if (showList) {
            setShowList(false);
            return;
        }

        try {
            const response = await axios.get(`${API_BASE_URL}/api/experiments/${courseId}/attachments`);
            setAttachments(response.data || []);
            setShowList(true);
        } catch (error) {
            console.error('Failed to load attachments:', error);
        }
    };

    return (
        <div className="lab-attachment-panel">
            <button type="button" className="lab-attachment-toggle" onClick={loadAttachments}>
                {showList ? TEXT.hideAttachment : TEXT.viewAttachment}
            </button>
            {showList ? (
                <ul className="lab-attachment-list">
                    {attachments.length === 0 ? (
                        <li className="lab-attachment-empty">{TEXT.noAttachment}</li>
                    ) : (
                        attachments.map((att) => (
                            <li key={att.id}>
                                <span>{att.filename}</span>
                                <button
                                    type="button"
                                    onClick={() => window.open(`${API_BASE_URL}/api/attachments/${att.id}/download`, '_blank')}
                                >
                                    {TEXT.download}
                                </button>
                            </li>
                        ))
                    )}
                </ul>
            ) : null}
        </div>
    );
}

function StudentResourcePanel({ username }) {
    const [resources, setResources] = useState([]);
    const [resourceLoading, setResourceLoading] = useState(false);
    const [searchName, setSearchName] = useState('');
    const [searchType, setSearchType] = useState('');
    const [totalCount, setTotalCount] = useState(0);
    const [detailVisible, setDetailVisible] = useState(false);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailData, setDetailData] = useState(null);

    const loadResources = async ({ name = searchName, fileType = searchType } = {}) => {
        setResourceLoading(true);
        try {
            const response = await axios.get(`${API_BASE_URL}/api/student/resources`, {
                params: {
                    student_id: username,
                    name: name || undefined,
                    file_type: fileType || undefined
                }
            });
            const payload = response.data || {};
            setResources(Array.isArray(payload.items) ? payload.items : []);
            setTotalCount(Number.isFinite(payload.total) ? payload.total : 0);
        } catch (error) {
            console.error('Failed to load student resources:', error);
            alert(TEXT.resourceLoadError);
        } finally {
            setResourceLoading(false);
        }
    };

    useEffect(() => {
        loadResources({ name: '', fileType: '' });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [username]);

    const openResourceDetail = async (resourceId) => {
        setDetailVisible(true);
        setDetailLoading(true);
        setDetailData(null);
        try {
            const response = await axios.get(`${API_BASE_URL}/api/student/resources/${resourceId}`, {
                params: { student_id: username }
            });
            setDetailData(response.data || null);
        } catch (error) {
            console.error('Failed to load resource detail:', error);
            alert(error.response?.data?.detail || TEXT.resourceDetailError);
            setDetailVisible(false);
        } finally {
            setDetailLoading(false);
        }
    };

    return (
        <div className="lab-resource-panel">
            <div className="lab-resource-toolbar">
                <div className="lab-resource-search">
                    <input
                        type="text"
                        placeholder={TEXT.resourceNamePlaceholder}
                        value={searchName}
                        onChange={(event) => setSearchName(event.target.value)}
                    />
                    <select value={searchType} onChange={(event) => setSearchType(event.target.value)}>
                        {RESOURCE_TYPE_OPTIONS.map((item) => (
                            <option key={item.value || 'all'} value={item.value}>
                                {item.label}
                            </option>
                        ))}
                    </select>
                    <button type="button" onClick={() => loadResources()}>
                        {TEXT.resourceSearch}
                    </button>
                </div>
                <span className="lab-resource-total">{`${TEXT.resourceTotalPrefix} ${totalCount} ${TEXT.resourceTotalSuffix}`}</span>
            </div>

            <div className="lab-resource-table-wrap">
                <table className="lab-resource-table">
                    <thead>
                        <tr>
                            <th>{TEXT.resourceFileName}</th>
                            <th>{TEXT.resourceFileType}</th>
                            <th>{TEXT.resourceCreatedAt}</th>
                            <th>{TEXT.operation}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {resourceLoading ? (
                            <tr>
                                <td colSpan="4" className="lab-resource-empty-row">{TEXT.resourceLoading}</td>
                            </tr>
                        ) : resources.length === 0 ? (
                            <tr>
                                <td colSpan="4" className="lab-resource-empty-row">{TEXT.resourceEmpty}</td>
                            </tr>
                        ) : (
                            resources.map((resource) => (
                                <tr key={resource.id}>
                                    <td>{resource.filename}</td>
                                    <td>{resource.file_type || '-'}</td>
                                    <td>{formatDateTime(resource.created_at)}</td>
                                    <td>
                                        <button
                                            type="button"
                                            className="lab-resource-link detail"
                                            onClick={() => openResourceDetail(resource.id)}
                                        >
                                            {TEXT.detail}
                                        </button>
                                        <button
                                            type="button"
                                            className="lab-resource-link download"
                                            onClick={() => window.open(`${API_BASE_URL}/api/student/resources/${resource.id}/download?student_id=${encodeURIComponent(username)}`, '_blank')}
                                        >
                                            {TEXT.download}
                                        </button>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {detailVisible ? (
                <div className="lab-resource-modal-mask" onClick={() => setDetailVisible(false)}>
                    <div className="lab-resource-modal" onClick={(event) => event.stopPropagation()}>
                        <div className="lab-resource-modal-header">
                            <h3>{detailData?.filename || TEXT.detail}</h3>
                            <button type="button" onClick={() => setDetailVisible(false)}>{TEXT.close}</button>
                        </div>
                        <div className="lab-resource-modal-body">
                            {detailLoading ? (
                                <div className="lab-resource-preview-empty">{TEXT.resourceLoading}</div>
                            ) : (
                                <ResourcePreviewContent
                                    detailData={detailData}
                                    accessQueryKey="student_id"
                                    accessQueryValue={username}
                                    loadingText={TEXT.resourceLoading}
                                    emptyText={TEXT.noPreviewContent}
                                    unsupportedText={TEXT.unsupportedPreview}
                                />
                            )}
                        </div>
                        {detailData ? (
                            <div className="lab-resource-modal-footer">
                                <button
                                    type="button"
                                    className="lab-resource-download-btn"
                                    onClick={() => window.open(`${API_BASE_URL}/api/student/resources/${detailData.id}/download?student_id=${encodeURIComponent(username)}`, '_blank')}
                                >
                                    {TEXT.download}
                                </button>
                            </div>
                        ) : null}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function LabModuleIcon() {
    return (
        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
            <path d="M6.5 5H3.5C2.95 5 2.5 5.45 2.5 6V18C2.5 18.55 2.95 19 3.5 19H20.5C21.05 19 21.5 18.55 21.5 18V6C21.5 5.45 21.05 5 20.5 5H17.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            <path d="M9.2 5V4.2C9.2 3.54 9.74 3 10.4 3H13.6C14.26 3 14.8 3.54 14.8 4.2V5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            <rect x="7.2" y="9" width="9.6" height="8" rx="1.6" stroke="currentColor" strokeWidth="1.8"/>
            <path d="M11.2 12.9H12.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
        </svg>
    );
}

function ResourceModuleIcon() {
    return (
        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
            <rect x="4" y="3.5" width="16" height="17" rx="2.2" stroke="currentColor" strokeWidth="1.8"/>
            <path d="M8 8H16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            <path d="M8 12H16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
            <path d="M8 16H12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
        </svg>
    );
}

export default StudentCourseList;

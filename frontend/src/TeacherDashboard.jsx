// TeacherDashboard.jsx - 教师管理后台
import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import TeacherReview from './TeacherReview';
import TeacherUserManagement from './TeacherUserManagement';
import ResourceFileManagement from './ResourceFileManagement';
import './TeacherDashboard.css';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:8001';

function TeacherDashboard({ username }) {
    const [activeTab, setActiveTab] = useState('courses');
    const [courses, setCourses] = useState([]);
    const [studentProgress, setStudentProgress] = useState([]);
    const [submissions, setSubmissions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showCreateForm, setShowCreateForm] = useState(false);
    const [editingCourse, setEditingCourse] = useState(null);

    useEffect(() => {
        loadCourses();
        loadStudentProgress();
    }, []);

    const loadCourses = async () => {
        try {
            const res = await axios.get(`${API_BASE_URL}/api/teacher/courses?teacher_username=${username}`);
            setCourses(res.data);
            setLoading(false);
        } catch (error) {
            console.error('加载课程失败:', error);
            setLoading(false);
        }
    };

    const loadStudentProgress = async () => {
        try {
            const res = await axios.get(`${API_BASE_URL}/api/teacher/progress?teacher_username=${username}`);
            setStudentProgress(res.data);
        } catch (error) {
            console.error('加载进度失败:', error);
        }
    };

    const loadSubmissions = async () => {
        setLoading(true);
        try {
            // Load all experiments first
            const exps = await axios.get(`${API_BASE_URL}/api/experiments`);
            let allSubmissions = [];

            // For each experiment, fetch submissions
            for (const exp of exps.data) {
                try {
                    const subs = await axios.get(`${API_BASE_URL}/api/teacher/experiments/${exp.id}/submissions`);
                    allSubmissions = [...allSubmissions, ...subs.data];
                } catch (e) {
                    console.warn(`无法获取实验 ${exp.title} 的提交`);
                }
            }
            setSubmissions(allSubmissions);
        } catch (error) {
            console.error('加载提交失败:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleGrade = async (id, score, comment) => {
        try {
            await axios.post(`${API_BASE_URL}/api/teacher/grade/${id}`, null, {
                params: { score, comment, teacher_username: username }
            });
            alert('评分成功');
            loadSubmissions();
        } catch (error) {
            console.error('评分失败:', error);
            alert('评分失败');
        }
    };

    // Load submissions when review tab is active
    useEffect(() => {
        if (activeTab === 'review') {
            loadSubmissions();
        }
    }, [activeTab]);

    const togglePublish = async (courseId, currentStatus) => {
        try {
            await axios.patch(
                `${API_BASE_URL}/api/teacher/courses/${courseId}/publish?teacher_username=${username}&published=${!currentStatus}`
            );
            loadCourses();
            alert(currentStatus ? '已取消发布' : '已发布');
        } catch (error) {
            console.error('操作失败:', error);
            alert('操作失败');
        }
    };

    const deleteCourse = async (courseId) => {
        if (!window.confirm('确定删除该课程吗？')) return;

        try {
            await axios.delete(`${API_BASE_URL}/api/experiments/${courseId}`);
            loadCourses();
            alert('删除成功');
        } catch (error) {
            console.error('删除失败:', error);
            alert('删除失败');
        }
    };

    const createCourse = async (formData) => {
        try {
            const courseData = {
                ...formData,
                created_by: username
            };
            const response = await axios.post(`${API_BASE_URL}/api/experiments`, courseData);
            loadCourses();
            // Removed alert here, moved to modal
            return response.data; // Return course data with ID
        } catch (error) {
            console.error('创建失败:', error);
            alert('创建失败');
            throw error;
        }
    };

    const updateCourse = async (course, formData) => {
        try {
            const courseData = {
                ...course,
                ...formData,
                created_by: course.created_by || username,
                created_at: course.created_at || new Date().toISOString(),
                resources: course.resources || { cpu: 1.0, memory: '2G', storage: '1G' }
            };
            const response = await axios.put(`${API_BASE_URL}/api/experiments/${course.id}`, courseData);
            loadCourses();
            return response.data;
        } catch (error) {
            console.error('更新失败:', error);
            alert('更新失败');
            throw error;
        }
    };

    return (
        <div className="teacher-dashboard">
            <header className="teacher-header">
                <h1>教师管理后台</h1>
                <div className="teacher-info">
                    <span>{username}</span>
                    <button onClick={() => {
                        localStorage.clear(); // 清除所有缓存，包括 username, userRole, isLoggedIn
                        window.location.reload();
                    }}>退出</button>
                </div>
            </header>

            <nav className="teacher-nav">
                <button
                    className={activeTab === 'courses' ? 'active' : ''}
                    onClick={() => setActiveTab('courses')}
                >
                    课程管理
                </button>
                <button
                    className={activeTab === 'progress' ? 'active' : ''}
                    onClick={() => setActiveTab('progress')}
                >
                    学生进度
                </button>
                <button
                    className={activeTab === 'review' ? 'active' : ''}
                    onClick={() => setActiveTab('review')}
                >
                    提交审阅
                </button>
                <button
                    className={activeTab === 'users' ? 'active' : ''}
                    onClick={() => setActiveTab('users')}
                >
                    用户管理
                </button>
                <button
                    className={activeTab === 'resources' ? 'active' : ''}
                    onClick={() => setActiveTab('resources')}
                >
                    资源文件管理
                </button>
            </nav>

            <main className="teacher-main">
                {activeTab === 'courses' && (
                    <CourseManagement
                        courses={courses}
                        loading={loading}
                        onTogglePublish={togglePublish}
                        onDelete={deleteCourse}
                        onShowCreate={() => {
                            setEditingCourse(null);
                            setShowCreateForm(true);
                        }}
                        onEdit={(course) => {
                            setEditingCourse(course);
                            setShowCreateForm(true);
                        }}
                    />
                )}

                {activeTab === 'progress' && (
                    <StudentProgress progress={studentProgress} />
                )}

                {activeTab === 'review' && (
                    <TeacherReview
                        username={username}
                        submissions={submissions}
                        loading={loading}
                        onGrade={handleGrade}
                    />
                )}

                {activeTab === 'users' && (
                    <TeacherUserManagement username={username} />
                )}
                {activeTab === 'resources' && (
                    <ResourceFileManagement username={username} />
                )}
            </main>

            {showCreateForm && (
                <CreateCourseModal
                    initialCourse={editingCourse}
                    onClose={() => {
                        setShowCreateForm(false);
                        setEditingCourse(null);
                    }}
                    onCreate={createCourse}
                    onUpdate={updateCourse}
                />
            )}
        </div>
    );
}

function CourseManagement({ courses, loading, onTogglePublish, onDelete, onShowCreate, onEdit }) {
    if (loading) return <div className="loading">加载中...</div>;

    return (
        <div className="course-management">
            <div className="course-header">
                <h2>我的课程</h2>
                <button className="create-btn" onClick={onShowCreate}>+ 创建课程</button>
            </div>

            <div className="course-list">
                {courses.length === 0 ? (
                    <div className="empty">暂无课程</div>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>课程名称</th>
                                <th>难度</th>
                                <th>状态</th>
                                <th>创建时间</th>
                                <th>操作</th>
                            </tr>
                        </thead>
                        <tbody>
                            {courses.map(course => (
                                <tr key={course.id}>
                                    <td>{course.title}</td>
                                    <td>{course.difficulty}</td>
                                    <td>
                                        <span className={`status ${course.published ? 'published' : 'draft'}`}>
                                            {course.published ? '已发布' : '草稿'}
                                        </span>
                                    </td>
                                    <td>{new Date(course.created_at).toLocaleDateString()}</td>
                                    <td>
                                        <button onClick={() => onEdit(course)}>编辑</button>
                                        <button onClick={() => onTogglePublish(course.id, course.published)}>
                                            {course.published ? '取消发布' : '发布'}
                                        </button>
                                        <button className="danger" onClick={() => onDelete(course.id)}>
                                            删除
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}

function StudentProgress({ progress }) {
    const [statusFilter, setStatusFilter] = useState('all');

    const isCompleted = (status) => status === '已提交' || status === '已评分';

    const totalCount = progress.length;
    const completedCount = useMemo(
        () => progress.filter((item) => isCompleted(item.status)).length,
        [progress]
    );
    const incompleteCount = totalCount - completedCount;
    const completionRate = totalCount > 0 ? ((completedCount / totalCount) * 100).toFixed(1) : '0.0';

    const filteredProgress = useMemo(() => {
        if (statusFilter === 'completed') {
            return progress.filter((item) => isCompleted(item.status));
        }
        if (statusFilter === 'incomplete') {
            return progress.filter((item) => !isCompleted(item.status));
        }
        return progress;
    }, [progress, statusFilter]);

    return (
        <div className="student-progress">
            <h2>学生完成情况</h2>
            <div className="progress-stats">
                <div className="progress-stat-card">
                    <div className="label">总记录</div>
                    <div className="value">{totalCount}</div>
                </div>
                <div className="progress-stat-card success">
                    <div className="label">已完成</div>
                    <div className="value">{completedCount}</div>
                </div>
                <div className="progress-stat-card warning">
                    <div className="label">未完成</div>
                    <div className="value">{incompleteCount}</div>
                </div>
                <div className="progress-stat-card info">
                    <div className="label">完成率</div>
                    <div className="value">{completionRate}%</div>
                </div>
            </div>

            <div className="progress-filter-bar">
                <label htmlFor="progress-filter">筛选：</label>
                <select
                    id="progress-filter"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                >
                    <option value="all">全部</option>
                    <option value="completed">已完成</option>
                    <option value="incomplete">未完成</option>
                </select>
            </div>

            {progress.length === 0 ? (
                <div className="empty">暂无数据</div>
            ) : (
                <table>
                    <thead>
                        <tr>
                            <th>学生账号</th>
                            <th>课程ID</th>
                            <th>状态</th>
                            <th>开始时间</th>
                            <th>提交时间</th>
                            <th>分数</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredProgress.map((item, idx) => (
                            <tr key={idx}>
                                <td>{item.student_id}</td>
                                <td>{item.experiment_id}</td>
                                <td>{item.status}</td>
                                <td>{item.start_time ? new Date(item.start_time).toLocaleString() : '-'}</td>
                                <td>{item.submit_time ? new Date(item.submit_time).toLocaleString() : '-'}</td>
                                <td>{item.score !== null ? `${item.score}分` : '-'}</td>
                            </tr>
                        ))}
                        {filteredProgress.length === 0 && (
                            <tr>
                                <td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: '#909399' }}>
                                    当前筛选条件下暂无数据
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            )}
        </div>
    );
}

function CreateCourseModal({ initialCourse, onClose, onCreate, onUpdate }) {
    const isEditMode = Boolean(initialCourse);
    const [formData, setFormData] = useState(() => ({
        title: initialCourse?.title || '',
        description: initialCourse?.description || '',
        difficulty: initialCourse?.difficulty || '初级',
        tags: Array.isArray(initialCourse?.tags) ? initialCourse.tags.join(', ') : '',
        notebook_path: initialCourse?.notebook_path || '',
        published: Boolean(initialCourse?.published)
    }));
    const [selectedFiles, setSelectedFiles] = useState([]);

    const handleFileChange = (e) => {
        const newFiles = Array.from(e.target.files);
        setSelectedFiles(prevFiles => {
            const existingKeys = new Set(prevFiles.map(f => `${f.name}-${f.size}`));
            const uniqueNewFiles = newFiles.filter(f => !existingKeys.has(`${f.name}-${f.size}`));
            return [...prevFiles, ...uniqueNewFiles];
        });
        e.target.value = '';
    };

    const removeFile = (index) => {
        const newFiles = [...selectedFiles];
        newFiles.splice(index, 1);
        setSelectedFiles(newFiles);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            const data = {
                ...formData,
                tags: formData.tags ? formData.tags.split(',').map(t => t.trim()).filter(t => t) : []
            };

            const course = isEditMode
                ? await onUpdate(initialCourse, data)
                : await onCreate(data);

            // 2. Upload Attachments if any
            if (course && course.id && selectedFiles.length > 0) {
                const uploadData = new FormData();
                selectedFiles.forEach(file => {
                    uploadData.append('files', file);
                });

                await axios.post(
                    `${API_BASE_URL}/api/teacher/experiments/${course.id}/attachments`,
                    uploadData,
                    { headers: { 'Content-Type': 'multipart/form-data' } }
                );
            }

            alert(isEditMode ? '更新成功' : '创建成功');
            onClose();
        } catch (error) {
            console.error(isEditMode ? '更新失败:' : '创建失败:', error);
            alert(isEditMode ? '更新失败' : '创建失败');
        }
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content" onClick={e => e.stopPropagation()}>
                <h2>{isEditMode ? '编辑课程' : '创建课程'}</h2>
                <form onSubmit={handleSubmit}>
                    <div className="form-group">
                        <label>课程名称 <span style={{ color: 'red' }}>*</span></label>
                        <input
                            type="text"
                            value={formData.title}
                            onChange={e => setFormData({ ...formData, title: e.target.value })}
                            required
                        />
                    </div>
                    {/* ... (previous fields title, description, difficulty, tags) ... */}
                    <div className="form-group">
                        <label>课程描述</label>
                        <textarea
                            value={formData.description}
                            onChange={e => setFormData({ ...formData, description: e.target.value })}
                            placeholder="可选"
                        />
                    </div>
                    <div className="form-group">
                        <label>难度</label>
                        <select
                            value={formData.difficulty}
                            onChange={e => setFormData({ ...formData, difficulty: e.target.value })}
                        >
                            <option value="初级">初级</option>
                            <option value="中级">中级</option>
                            <option value="高级">高级</option>
                        </select>
                    </div>
                    <div className="form-group">
                        <label>标签（逗号分隔）</label>
                        <input
                            type="text"
                            value={formData.tags}
                            onChange={e => setFormData({ ...formData, tags: e.target.value })}
                            placeholder="Python, 数据分析"
                        />
                    </div>
                    <div className="form-group">
                        <label>Notebook路径</label>
                        <input
                            type="text"
                            value={formData.notebook_path}
                            onChange={e => setFormData({ ...formData, notebook_path: e.target.value })}
                            placeholder="course/example.ipynb (可选)"
                        />
                    </div>

                    <div className="form-group">
                        <label>附件上传 (可选)</label>
                        <input
                            type="file"
                            multiple
                            onChange={handleFileChange}
                            style={{ padding: '5px' }}
                        />
                        {selectedFiles.length > 0 && (
                            <ul className="file-list" style={{ marginTop: '10px', fontSize: '0.9em', color: '#666' }}>
                                {selectedFiles.map((file, idx) => (
                                    <li key={idx} style={{ display: 'flex', justifyContent: 'space-between' }}>
                                        {file.name} ({(file.size / 1024).toFixed(1)} KB)
                                        <span
                                            onClick={() => removeFile(idx)}
                                            style={{ color: 'red', cursor: 'pointer', marginLeft: '10px' }}
                                        >
                                            删除
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="form-group checkbox">
                        <label>
                            <input
                                type="checkbox"
                                checked={formData.published}
                                onChange={e => setFormData({ ...formData, published: e.target.checked })}
                            />
                            立即发布
                        </label>
                    </div>
                    <div className="form-actions">
                        <button type="button" onClick={onClose}>取消</button>
                        <button type="submit">{isEditMode ? '保存' : '创建'}</button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default TeacherDashboard;

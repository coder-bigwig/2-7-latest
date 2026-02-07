# experiment_manager.py - 实验管理核心API

from fastapi import FastAPI, HTTPException, Depends, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Tuple
from datetime import datetime
from enum import Enum
import csv
import hashlib
import io
import json
import mimetypes
import shutil
import uuid
import os
import zipfile
import xml.etree.ElementTree as ET

app = FastAPI(title="实训平台 - 实验管理API")

JUPYTER_TOKEN = os.getenv("JUPYTER_TOKEN", "training2024")

# 教师账号列表
TEACHER_ACCOUNTS = [
    'teacher_001',
    'teacher_002',
    'teacher_003',
    'teacher_004',
    'teacher_005'
]

def is_teacher(username: str) -> bool:
    """判断用户是否为教师"""
    return username in TEACHER_ACCOUNTS


DEFAULT_PASSWORD = "123456"
UPLOAD_DIR = "/app/uploads"
USER_REGISTRY_FILE = os.path.join(UPLOAD_DIR, "user_registry.json")
RESOURCE_REGISTRY_FILE = os.path.join(UPLOAD_DIR, "resource_registry.json")
TEXT_PREVIEW_CHAR_LIMIT = 20000
ALLOWED_RESOURCE_EXTENSIONS = {
    ".pdf",
    ".doc",
    ".docx",
    ".md",
    ".markdown",
    ".txt",
    ".csv",
    ".json",
    ".ppt",
    ".pptx",
    ".xls",
    ".xlsx",
}
TEMPLATE_HEADERS = ["学号", "姓名", "班级", "单位名称", "手机号", "入学年级"]
LEGACY_TEMPLATE_HEADERS = TEMPLATE_HEADERS[:5]
DEFAULT_ADMISSION_YEAR_OPTIONS = ["2020", "2021", "2022", "2023", "2024", "2025", "2026", "2027", "2028"]
CLASS_TEMPLATE_HEADERS = ["入学年级", "专业", "班级"]

os.makedirs(UPLOAD_DIR, exist_ok=True)

# CORS配置
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==================== 数据模型 ====================

class DifficultyLevel(str, Enum):
    BEGINNER = "初级"
    INTERMEDIATE = "中级"
    ADVANCED = "高级"

class ExperimentStatus(str, Enum):
    NOT_STARTED = "未开始"
    IN_PROGRESS = "进行中"
    SUBMITTED = "已提交"
    GRADED = "已评分"

class Experiment(BaseModel):
    id: str = None
    title: str
    description: Optional[str] = None
    difficulty: DifficultyLevel = DifficultyLevel.BEGINNER
    tags: List[str] = []
    notebook_path: Optional[str] = None
    resources: dict = {"cpu": 1.0, "memory": "2G", "storage": "1G"}
    deadline: Optional[datetime] = None
    created_at: datetime = None
    created_by: str
    published: bool = True  # 是否发布给学生
    
    class Config:
        json_encoders = {
            datetime: lambda v: v.isoformat()
        }

class StudentExperiment(BaseModel):
    id: str = None
    experiment_id: str
    student_id: str
    status: ExperimentStatus = ExperimentStatus.NOT_STARTED
    start_time: Optional[datetime] = None
    submit_time: Optional[datetime] = None
    notebook_content: Optional[str] = None
    score: Optional[float] = None
    ai_feedback: Optional[str] = None
    teacher_comment: Optional[str] = None

class SubmitExperimentRequest(BaseModel):
    notebook_content: str


class LoginRequest(BaseModel):
    username: str
    password: str


class ClassCreateRequest(BaseModel):
    name: str
    teacher_username: str


class ClassRecord(BaseModel):
    id: str
    name: str
    created_by: str
    created_at: datetime


class StudentRecord(BaseModel):
    student_id: str
    username: str
    real_name: str
    class_name: str
    admission_year: str = ""
    organization: str
    phone: str
    role: str = "student"
    password_hash: str
    created_at: datetime
    updated_at: datetime


class PDFAnnotation(BaseModel):
    id: str
    teacher_username: str
    content: str
    created_at: datetime


class StudentSubmissionPDF(BaseModel):
    id: str
    student_exp_id: str
    experiment_id: str
    student_id: str
    filename: str
    file_path: str
    content_type: str
    size: int
    created_at: datetime
    viewed: bool = False
    viewed_at: Optional[datetime] = None
    viewed_by: Optional[str] = None
    reviewed: bool = False
    reviewed_at: Optional[datetime] = None
    reviewed_by: Optional[str] = None
    annotations: List[PDFAnnotation] = Field(default_factory=list)


class PDFAnnotationCreateRequest(BaseModel):
    teacher_username: str
    content: str


class ResourceFile(BaseModel):
    id: str
    filename: str
    file_path: str
    file_type: str
    content_type: str
    size: int
    created_at: datetime
    created_by: str

# ==================== 模拟数据库 ====================
# 生产环境应使用 PostgreSQL + SQLAlchemy

experiments_db = {}
student_experiments_db = {}
classes_db: Dict[str, ClassRecord] = {}
students_db: Dict[str, StudentRecord] = {}
submission_pdfs_db: Dict[str, StudentSubmissionPDF] = {}
resource_files_db: Dict[str, ResourceFile] = {}


def _hash_password(password: str) -> str:
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def _normalize_text(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _normalize_admission_year(value) -> str:
    raw = _normalize_text(value)
    if not raw:
        return ""
    digits = "".join(ch for ch in raw if ch.isdigit())
    if len(digits) == 4 and digits.startswith("20"):
        return digits
    if len(digits) == 2:
        return f"20{digits}"
    return ""


def _infer_admission_year(student_id: str) -> str:
    normalized_student_id = _normalize_text(student_id)
    if len(normalized_student_id) >= 2 and normalized_student_id[:2].isdigit():
        return f"20{normalized_student_id[:2]}"
    return ""


def _format_admission_year_label(admission_year: str) -> str:
    normalized = _normalize_admission_year(admission_year)
    return f"{normalized}级" if normalized else ""


def _build_class_name(admission_year: str, major_name: str, class_name: str) -> str:
    normalized_year = _normalize_admission_year(admission_year)
    normalized_major = _normalize_text(major_name)
    normalized_class = _normalize_text(class_name)
    if not (normalized_year and normalized_major and normalized_class):
        return ""
    return f"{normalized_year}级{normalized_major}{normalized_class}"


def _ensure_teacher(teacher_username: str):
    if not is_teacher(teacher_username):
        raise HTTPException(status_code=403, detail="权限不足")


def _ensure_student(student_id: str):
    normalized_student_id = _normalize_text(student_id)
    if not normalized_student_id or normalized_student_id not in students_db:
        raise HTTPException(status_code=404, detail="学生不存在")


def _class_to_dict(record: ClassRecord) -> dict:
    payload = record.dict()
    payload["created_at"] = record.created_at.isoformat()
    return payload


def _student_to_dict(record: StudentRecord) -> dict:
    payload = record.dict()
    payload["created_at"] = record.created_at.isoformat()
    payload["updated_at"] = record.updated_at.isoformat()
    return payload


def _save_user_registry():
    payload = {
        "classes": [_class_to_dict(item) for item in classes_db.values()],
        "students": [_student_to_dict(item) for item in students_db.values()],
    }
    tmp_path = f"{USER_REGISTRY_FILE}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as file_obj:
        json.dump(payload, file_obj, ensure_ascii=False, indent=2)
    os.replace(tmp_path, USER_REGISTRY_FILE)


def _load_user_registry():
    classes_db.clear()
    students_db.clear()

    if not os.path.exists(USER_REGISTRY_FILE):
        return

    try:
        with open(USER_REGISTRY_FILE, "r", encoding="utf-8") as file_obj:
            payload = json.load(file_obj)
    except Exception as exc:
        print(f"Failed to load user registry: {exc}")
        return

    for item in payload.get("classes", []):
        try:
            record = ClassRecord(**item)
            classes_db[record.id] = record
        except Exception as exc:
            print(f"Invalid class record skipped: {exc}")

    for item in payload.get("students", []):
        try:
            record = StudentRecord(**item)
            if not record.admission_year:
                record.admission_year = _infer_admission_year(record.student_id)
            students_db[record.student_id] = record
        except Exception as exc:
            print(f"Invalid student record skipped: {exc}")


def _resource_to_dict(record: ResourceFile) -> dict:
    payload = record.dict()
    payload["created_at"] = record.created_at.isoformat()
    return payload


def _save_resource_registry():
    payload = {
        "items": [_resource_to_dict(item) for item in resource_files_db.values()],
    }
    tmp_path = f"{RESOURCE_REGISTRY_FILE}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as file_obj:
        json.dump(payload, file_obj, ensure_ascii=False, indent=2)
    os.replace(tmp_path, RESOURCE_REGISTRY_FILE)


def _load_resource_registry():
    resource_files_db.clear()
    if not os.path.exists(RESOURCE_REGISTRY_FILE):
        return

    try:
        with open(RESOURCE_REGISTRY_FILE, "r", encoding="utf-8") as file_obj:
            payload = json.load(file_obj)
    except Exception as exc:
        print(f"Failed to load resource registry: {exc}")
        return

    for item in payload.get("items", []):
        try:
            record = ResourceFile(**item)
            if os.path.exists(record.file_path):
                resource_files_db[record.id] = record
        except Exception as exc:
            print(f"Invalid resource record skipped: {exc}")


def _normalize_file_type(file_type: str) -> str:
    if not file_type:
        return ""
    return file_type.lower().strip().lstrip(".")


def _resource_preview_mode(record: ResourceFile) -> str:
    file_type = _normalize_file_type(record.file_type)
    if file_type == "pdf":
        return "pdf"
    if file_type in {"xls", "xlsx"}:
        return "sheet"
    if file_type in {"md", "markdown"}:
        return "markdown"
    if file_type in {"txt", "csv", "json", "py", "log"}:
        return "text"
    if file_type == "docx":
        return "docx"
    return "unsupported"


def _read_text_preview(file_path: str) -> str:
    content = None
    for encoding in ("utf-8-sig", "utf-8", "gbk"):
        try:
            with open(file_path, "r", encoding=encoding) as file_obj:
                content = file_obj.read(TEXT_PREVIEW_CHAR_LIMIT + 1)
            break
        except UnicodeDecodeError:
            continue
    if content is None:
        raise HTTPException(status_code=400, detail="文本文件编码无法识别")
    if len(content) > TEXT_PREVIEW_CHAR_LIMIT:
        return f"{content[:TEXT_PREVIEW_CHAR_LIMIT]}\n\n...（预览内容已截断）"
    return content


def _read_docx_preview(file_path: str) -> str:
    try:
        with zipfile.ZipFile(file_path, "r") as archive:
            xml_bytes = archive.read("word/document.xml")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Word 文档解析失败: {exc}") from exc

    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise HTTPException(status_code=400, detail=f"Word 文档内容损坏: {exc}") from exc

    namespace = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    lines = []
    for paragraph in root.findall(".//w:p", namespace):
        text_parts = [node.text for node in paragraph.findall(".//w:t", namespace) if node.text]
        if text_parts:
            lines.append("".join(text_parts))

    text = "\n".join(lines)
    if len(text) > TEXT_PREVIEW_CHAR_LIMIT:
        return f"{text[:TEXT_PREVIEW_CHAR_LIMIT]}\n\n...（预览内容已截断）"
    return text


def _resource_to_payload(record: ResourceFile, route_prefix: str = "/api/admin/resources") -> dict:
    normalized_prefix = route_prefix.rstrip("/")
    preview_mode = _resource_preview_mode(record)
    return {
        "id": record.id,
        "filename": record.filename,
        "file_type": record.file_type,
        "content_type": record.content_type,
        "size": record.size,
        "created_at": record.created_at,
        "created_by": record.created_by,
        "preview_mode": preview_mode,
        "previewable": preview_mode != "unsupported",
        "preview_url": f"{normalized_prefix}/{record.id}/preview",
        "download_url": f"{normalized_prefix}/{record.id}/download",
    }


def _get_resource_or_404(resource_id: str) -> ResourceFile:
    record = resource_files_db.get(resource_id)
    if not record:
        raise HTTPException(status_code=404, detail="资源文件不存在")
    return record


def _ensure_resource_file_exists(record: ResourceFile):
    if not os.path.exists(record.file_path):
        resource_files_db.pop(record.id, None)
        _save_resource_registry()
        raise HTTPException(status_code=404, detail="资源文件不存在")


def _list_resource_records(name_filter: str = "", type_filter: str = "") -> List[ResourceFile]:
    normalized_name_filter = (name_filter or "").strip().lower()
    normalized_type_filter = _normalize_file_type(type_filter or "")

    items = []
    for record in resource_files_db.values():
        if normalized_name_filter and normalized_name_filter not in record.filename.lower():
            continue
        if normalized_type_filter and _normalize_file_type(record.file_type) != normalized_type_filter:
            continue
        if not os.path.exists(record.file_path):
            continue
        items.append(record)

    items.sort(key=lambda item: item.created_at, reverse=True)
    return items


def _is_template_header(row_values: List[str]) -> bool:
    normalized = [_normalize_text(value) for value in row_values[:len(TEMPLATE_HEADERS)]]
    return (
        normalized[:len(TEMPLATE_HEADERS)] == TEMPLATE_HEADERS
        or normalized[:len(LEGACY_TEMPLATE_HEADERS)] == LEGACY_TEMPLATE_HEADERS
    )


def _read_rows_from_csv(file_content: bytes) -> List[Tuple[int, List[str]]]:
    try:
        content = file_content.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = file_content.decode("gbk")

    parsed_rows: List[Tuple[int, List[str]]] = []
    column_count = len(TEMPLATE_HEADERS)
    reader = csv.reader(io.StringIO(content))
    for row_index, row in enumerate(reader, start=1):
        values = [_normalize_text(value) for value in row[:column_count]]
        while len(values) < column_count:
            values.append("")
        if row_index == 1 and _is_template_header(values):
            continue
        if not any(values):
            continue
        parsed_rows.append((row_index, values))
    return parsed_rows


def _read_rows_from_xlsx(file_content: bytes) -> List[Tuple[int, List[str]]]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise HTTPException(status_code=500, detail="openpyxl is required for xlsx support") from exc

    parsed_rows: List[Tuple[int, List[str]]] = []
    column_count = len(TEMPLATE_HEADERS)
    workbook = load_workbook(io.BytesIO(file_content), read_only=True, data_only=True)
    sheet = workbook.active
    for row_index, row in enumerate(sheet.iter_rows(values_only=True), start=1):
        values = [_normalize_text(value) for value in list(row)[:column_count]]
        while len(values) < column_count:
            values.append("")
        if row_index == 1 and _is_template_header(values):
            continue
        if not any(values):
            continue
        parsed_rows.append((row_index, values))
    workbook.close()
    return parsed_rows


def _parse_student_import_rows(filename: str, file_content: bytes) -> List[Tuple[int, List[str]]]:
    extension = os.path.splitext((filename or "").lower())[1]
    if extension == ".csv":
        return _read_rows_from_csv(file_content)
    if extension == ".xlsx":
        return _read_rows_from_xlsx(file_content)
    raise HTTPException(status_code=400, detail="仅支持 .xlsx 或 .csv 文件")


def _build_csv_template() -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(TEMPLATE_HEADERS)
    return buffer.getvalue().encode("utf-8-sig")


def _build_xlsx_template() -> bytes:
    try:
        from openpyxl import Workbook
    except ImportError as exc:
        raise HTTPException(status_code=500, detail="openpyxl is required for xlsx support") from exc

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "students"
    sheet.append(TEMPLATE_HEADERS)
    output = io.BytesIO()
    workbook.save(output)
    workbook.close()
    return output.getvalue()


def _is_class_template_header(row_values: List[str]) -> bool:
    normalized = [_normalize_text(value) for value in row_values[:len(CLASS_TEMPLATE_HEADERS)]]
    return normalized == CLASS_TEMPLATE_HEADERS


def _read_class_rows_from_csv(file_content: bytes) -> List[Tuple[int, List[str]]]:
    try:
        content = file_content.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = file_content.decode("gbk")

    parsed_rows: List[Tuple[int, List[str]]] = []
    column_count = len(CLASS_TEMPLATE_HEADERS)
    reader = csv.reader(io.StringIO(content))
    for row_index, row in enumerate(reader, start=1):
        values = [_normalize_text(value) for value in row[:column_count]]
        while len(values) < column_count:
            values.append("")
        if row_index == 1 and _is_class_template_header(values):
            continue
        if not any(values):
            continue
        parsed_rows.append((row_index, values))
    return parsed_rows


def _read_class_rows_from_xlsx(file_content: bytes) -> List[Tuple[int, List[str]]]:
    try:
        from openpyxl import load_workbook
    except ImportError as exc:
        raise HTTPException(status_code=500, detail="openpyxl is required for xlsx support") from exc

    parsed_rows: List[Tuple[int, List[str]]] = []
    column_count = len(CLASS_TEMPLATE_HEADERS)
    workbook = load_workbook(io.BytesIO(file_content), read_only=True, data_only=True)
    sheet = workbook.active
    for row_index, row in enumerate(sheet.iter_rows(values_only=True), start=1):
        values = [_normalize_text(value) for value in list(row)[:column_count]]
        while len(values) < column_count:
            values.append("")
        if row_index == 1 and _is_class_template_header(values):
            continue
        if not any(values):
            continue
        parsed_rows.append((row_index, values))
    workbook.close()
    return parsed_rows


def _parse_class_import_rows(filename: str, file_content: bytes) -> List[Tuple[int, List[str]]]:
    extension = os.path.splitext((filename or "").lower())[1]
    if extension == ".csv":
        return _read_class_rows_from_csv(file_content)
    if extension == ".xlsx":
        return _read_class_rows_from_xlsx(file_content)
    raise HTTPException(status_code=400, detail="仅支持 .xlsx 或 .csv 文件")


def _build_class_csv_template() -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(CLASS_TEMPLATE_HEADERS)
    return buffer.getvalue().encode("utf-8-sig")


def _build_class_xlsx_template() -> bytes:
    try:
        from openpyxl import Workbook
    except ImportError as exc:
        raise HTTPException(status_code=500, detail="openpyxl is required for xlsx support") from exc

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "classes"
    sheet.append(CLASS_TEMPLATE_HEADERS)
    output = io.BytesIO()
    workbook.save(output)
    workbook.close()
    return output.getvalue()


def _get_submission_pdfs(student_exp_id: str) -> List[StudentSubmissionPDF]:
    items = [
        item for item in submission_pdfs_db.values()
        if item.student_exp_id == student_exp_id
    ]
    items.sort(key=lambda item: item.created_at, reverse=True)
    return items


def _pdf_status(item: StudentSubmissionPDF) -> str:
    if item.reviewed:
        return "已批阅"
    if item.viewed:
        return "已查看"
    return "未查看"


def _pdf_to_payload(item: StudentSubmissionPDF) -> dict:
    return {
        "id": item.id,
        "student_exp_id": item.student_exp_id,
        "experiment_id": item.experiment_id,
        "student_id": item.student_id,
        "filename": item.filename,
        "content_type": item.content_type,
        "size": item.size,
        "created_at": item.created_at,
        "download_url": f"/api/student-submissions/{item.id}/download",
        "viewed": item.viewed,
        "viewed_at": item.viewed_at,
        "viewed_by": item.viewed_by,
        "reviewed": item.reviewed,
        "reviewed_at": item.reviewed_at,
        "reviewed_by": item.reviewed_by,
        "review_status": _pdf_status(item),
        "annotations": [
            {
                "id": ann.id,
                "teacher_username": ann.teacher_username,
                "content": ann.content,
                "created_at": ann.created_at,
            }
            for ann in item.annotations
        ],
    }

# ==================== 初始化数据 ====================
from datetime import timedelta

@app.on_event("startup")
async def startup_event():
    """服务启动时初始化数据"""
    _load_user_registry()
    print(f"Loaded user registry: {len(classes_db)} classes, {len(students_db)} students")
    _load_resource_registry()
    print(f"Loaded resource registry: {len(resource_files_db)} files")

    if not experiments_db:
        print("初始化实验数据...")
        initial_experiments = [
            {
                "title": "Python 基础语法练习",
                "description": "本实验旨在帮助你熟悉 Python 的基本语法，包括变量、数据类型、控制流等。",
                "difficulty": "初级",
                "tags": ["Python", "基础", "语法"],
                "notebook_path": "course/python-basics.ipynb",
                "resources": {"cpu": 1.0, "memory": "1G", "storage": "512M"},
                "deadline": datetime.now() + timedelta(days=7),
                "created_by": "teacher_001",
                "published": True
            },
            {
                "title": "Pandas 数据分析入门",
                "description": "学习使用 Pandas 库进行基本的数据处理和分析操作，包括 DataFrame 的创建、索引、过滤等。",
                "difficulty": "中级",
                "tags": ["Data Science", "Pandas", "数据分析"],
                "notebook_path": "course/pandas-intro.ipynb",
                "resources": {"cpu": 1.0, "memory": "2G", "storage": "1G"},
                "deadline": datetime.now() + timedelta(days=14),
                "created_by": "teacher_001",
                "published": True
            },
            {
                "title": "机器学习模型训练实战",
                "description": "使用 Scikit-learn 构建一个简单的分类模型，并在真实数据集上进行训练和评估。",
                "difficulty": "高级",
                "tags": ["Machine Learning", "Scikit-learn", "AI"],
                "notebook_path": "course/ml-training.ipynb",
                "resources": {"cpu": 2.0, "memory": "4G", "storage": "2G"},
                "deadline": datetime.now() + timedelta(days=21),
                "created_by": "teacher_001",
                "published": True
            }
        ]
        
        for exp_data in initial_experiments:
            exp = Experiment(**exp_data)
            exp.id = str(uuid.uuid4())
            exp.created_at = datetime.now()
            experiments_db[exp.id] = exp
            print(f"已创建实验: {exp.title} (发布状态: {exp.published})")

# ==================== API端点 ====================

@app.get("/")
def root():
    return {"message": "实训平台 API", "version": "1.0.0"}

# ---------- 角色验证 ----------

@app.get("/api/check-role")
async def check_role(username: str):
    """检查用户角色"""
    return {
        "username": username,
        "role": "teacher" if is_teacher(username) else "student"
    }


@app.post("/api/auth/login")
async def login(payload: LoginRequest):
    """统一登录入口"""
    username = _normalize_text(payload.username)
    password = payload.password or ""
    if not username or not password:
        raise HTTPException(status_code=400, detail="用户名和密码不能为空")

    if is_teacher(username):
        if password != DEFAULT_PASSWORD:
            raise HTTPException(status_code=401, detail="用户名或密码错误")
        return {"username": username, "role": "teacher"}

    student = students_db.get(username)
    if not student:
        raise HTTPException(status_code=401, detail="用户名或密码错误")
    if student.password_hash != _hash_password(password):
        raise HTTPException(status_code=401, detail="用户名或密码错误")

    return {
        "username": student.username,
        "role": student.role,
        "student_id": student.student_id,
        "real_name": student.real_name,
        "class_name": student.class_name,
        "organization": student.organization,
    }


# ---------- 工作台：用户信息批量导入与管理 ----------

@app.get("/api/admin/classes", response_model=List[ClassRecord])
async def list_admin_classes(teacher_username: str):
    _ensure_teacher(teacher_username)
    return sorted(classes_db.values(), key=lambda item: item.name)


@app.get("/api/admin/classes/template")
async def download_class_template(teacher_username: str, format: str = "xlsx"):
    _ensure_teacher(teacher_username)
    template_format = format.lower()

    if template_format == "csv":
        payload = _build_class_csv_template()
        return StreamingResponse(
            io.BytesIO(payload),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": "attachment; filename=class_import_template.csv"},
        )

    if template_format == "xlsx":
        payload = _build_class_xlsx_template()
        return StreamingResponse(
            io.BytesIO(payload),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=class_import_template.xlsx"},
        )

    raise HTTPException(status_code=400, detail="format 必须是 xlsx 或 csv")


@app.post("/api/admin/classes/import")
async def import_admin_classes(teacher_username: str, file: UploadFile = File(...)):
    _ensure_teacher(teacher_username)
    if not file.filename:
        raise HTTPException(status_code=400, detail="文件名不能为空")

    file_content = await file.read()
    parsed_rows = _parse_class_import_rows(file.filename, file_content)
    now = datetime.now()

    existing_class_names = {item.name for item in classes_db.values()}
    file_class_names = set()
    success_classes: List[ClassRecord] = []
    errors = []
    skipped_count = 0

    for row_number, row in parsed_rows:
        admission_year_raw, major_name, class_name = row
        normalized_year = _normalize_admission_year(admission_year_raw)
        normalized_major = _normalize_text(major_name)
        normalized_class = _normalize_text(class_name)

        if not all([normalized_year, normalized_major, normalized_class]):
            errors.append({"row": row_number, "reason": "入学年级、专业、班级不能为空"})
            continue

        merged_class_name = _build_class_name(normalized_year, normalized_major, normalized_class)
        if not merged_class_name:
            errors.append({"row": row_number, "reason": "班级名称格式无效"})
            continue

        if merged_class_name in existing_class_names:
            skipped_count += 1
            errors.append({"row": row_number, "reason": f"班级重复（系统中已存在）: {merged_class_name}"})
            continue

        if merged_class_name in file_class_names:
            skipped_count += 1
            errors.append({"row": row_number, "reason": f"班级重复（文件内）: {merged_class_name}"})
            continue

        file_class_names.add(merged_class_name)
        success_classes.append(
            ClassRecord(
                id=str(uuid.uuid4()),
                name=merged_class_name,
                created_by=teacher_username,
                created_at=now,
            )
        )

    for record in success_classes:
        classes_db[record.id] = record

    if success_classes:
        _save_user_registry()

    failed_count = len(errors) - skipped_count
    return {
        "total_rows": len(parsed_rows),
        "success_count": len(success_classes),
        "skipped_count": skipped_count,
        "failed_count": failed_count,
        "errors": errors,
    }


@app.post("/api/admin/classes", response_model=ClassRecord)
async def create_admin_class(payload: ClassCreateRequest):
    _ensure_teacher(payload.teacher_username)
    class_name = _normalize_text(payload.name)
    if not class_name:
        raise HTTPException(status_code=400, detail="班级名称不能为空")
    if any(item.name == class_name for item in classes_db.values()):
        raise HTTPException(status_code=400, detail="班级已存在")

    record = ClassRecord(
        id=str(uuid.uuid4()),
        name=class_name,
        created_by=payload.teacher_username,
        created_at=datetime.now(),
    )
    classes_db[record.id] = record
    _save_user_registry()
    return record


@app.delete("/api/admin/classes/{class_id}")
async def delete_admin_class(class_id: str, teacher_username: str):
    _ensure_teacher(teacher_username)
    if class_id not in classes_db:
        raise HTTPException(status_code=404, detail="班级不存在")

    class_name = classes_db[class_id].name
    if any(item.class_name == class_name for item in students_db.values()):
        raise HTTPException(status_code=409, detail="班级已被学生使用，无法删除")

    del classes_db[class_id]
    _save_user_registry()
    return {"message": "班级已删除"}


@app.get("/api/admin/students/template")
async def download_student_template(teacher_username: str, format: str = "xlsx"):
    _ensure_teacher(teacher_username)
    template_format = format.lower()

    if template_format == "csv":
        payload = _build_csv_template()
        return StreamingResponse(
            io.BytesIO(payload),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": "attachment; filename=student_import_template.csv"},
        )

    if template_format == "xlsx":
        payload = _build_xlsx_template()
        return StreamingResponse(
            io.BytesIO(payload),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": "attachment; filename=student_import_template.xlsx"},
        )

    raise HTTPException(status_code=400, detail="format 必须是 xlsx 或 csv")


@app.post("/api/admin/students/import")
async def import_students(teacher_username: str, file: UploadFile = File(...)):
    _ensure_teacher(teacher_username)
    if not file.filename:
        raise HTTPException(status_code=400, detail="文件名不能为空")

    file_content = await file.read()
    parsed_rows = _parse_student_import_rows(file.filename, file_content)

    class_names = {item.name for item in classes_db.values()}
    existing_student_ids = set(students_db.keys())
    file_student_ids = set()
    now = datetime.now()

    success_students: List[StudentRecord] = []
    errors = []
    skipped_count = 0

    for row_number, row in parsed_rows:
        student_id, real_name, class_name, organization, phone, admission_year_raw = row
        admission_year = _normalize_admission_year(admission_year_raw) or _infer_admission_year(student_id)
        if not all([student_id, real_name, class_name, organization, phone]):
            errors.append({"row": row_number, "student_id": student_id, "reason": "字段不能为空"})
            continue
        if not admission_year:
            errors.append({"row": row_number, "student_id": student_id, "reason": "入学年级无效"})
            continue
        if student_id in TEACHER_ACCOUNTS:
            errors.append({"row": row_number, "student_id": student_id, "reason": "学号不能与教师账号冲突"})
            continue
        if class_name not in class_names:
            errors.append({"row": row_number, "student_id": student_id, "reason": "班级不存在"})
            continue
        if student_id in existing_student_ids:
            skipped_count += 1
            errors.append({"row": row_number, "student_id": student_id, "reason": "学号重复（系统中已存在）"})
            continue
        if student_id in file_student_ids:
            skipped_count += 1
            errors.append({"row": row_number, "student_id": student_id, "reason": "学号重复（文件内）"})
            continue

        file_student_ids.add(student_id)
        success_students.append(
            StudentRecord(
                student_id=student_id,
                username=student_id,
                real_name=real_name,
                class_name=class_name,
                admission_year=admission_year,
                organization=organization,
                phone=phone,
                role="student",
                password_hash=_hash_password(DEFAULT_PASSWORD),
                created_at=now,
                updated_at=now,
            )
        )

    for item in success_students:
        students_db[item.student_id] = item

    if success_students:
        _save_user_registry()

    failed_count = len(errors) - skipped_count
    return {
        "total_rows": len(parsed_rows),
        "success_count": len(success_students),
        "skipped_count": skipped_count,
        "failed_count": failed_count,
        "errors": errors,
    }


@app.get("/api/admin/students")
async def list_admin_students(
    teacher_username: str,
    keyword: str = "",
    class_name: str = "",
    admission_year: str = "",
    page: int = 1,
    page_size: int = 20,
):
    _ensure_teacher(teacher_username)
    page = max(page, 1)
    page_size = max(1, min(page_size, 100))

    normalized_keyword = _normalize_text(keyword).lower()
    normalized_class_name = _normalize_text(class_name)
    normalized_admission_year = _normalize_admission_year(admission_year)
    students = list(students_db.values())

    if normalized_keyword:
        students = [
            item for item in students
            if normalized_keyword in item.student_id.lower() or normalized_keyword in item.real_name.lower()
        ]

    if normalized_class_name:
        students = [item for item in students if item.class_name == normalized_class_name]
    if normalized_admission_year:
        students = [
            item for item in students
            if _normalize_admission_year(item.admission_year) == normalized_admission_year
        ]

    students.sort(key=lambda item: item.created_at, reverse=True)
    total = len(students)
    start = (page - 1) * page_size
    end = start + page_size
    paged_students = students[start:end]

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [
            {
                "student_id": item.student_id,
                "username": item.username,
                "real_name": item.real_name,
                "class_name": item.class_name,
                "admission_year": _normalize_admission_year(item.admission_year),
                "admission_year_label": _format_admission_year_label(item.admission_year),
                "organization": item.organization,
                "phone": item.phone,
                "role": item.role,
                "created_at": item.created_at,
                "updated_at": item.updated_at,
            }
            for item in paged_students
        ],
    }


@app.get("/api/admin/students/admission-years")
async def list_admission_year_options(teacher_username: str):
    _ensure_teacher(teacher_username)
    year_set = {year for year in DEFAULT_ADMISSION_YEAR_OPTIONS}
    year_set.update(
        _normalize_admission_year(item.admission_year)
        for item in students_db.values()
        if _normalize_admission_year(item.admission_year)
    )
    years = sorted(year_set)
    return [{"value": year, "label": f"{year}级"} for year in years]


@app.post("/api/admin/students/{student_id}/reset-password")
async def reset_student_password(student_id: str, teacher_username: str):
    _ensure_teacher(teacher_username)
    if student_id not in students_db:
        raise HTTPException(status_code=404, detail="学生不存在")

    student = students_db[student_id]
    student.password_hash = _hash_password(DEFAULT_PASSWORD)
    student.updated_at = datetime.now()
    _save_user_registry()
    return {"message": "密码已重置", "student_id": student_id}


@app.delete("/api/admin/students/{student_id}")
async def delete_student(student_id: str, teacher_username: str):
    _ensure_teacher(teacher_username)
    if student_id not in students_db:
        raise HTTPException(status_code=404, detail="学生不存在")

    del students_db[student_id]
    _save_user_registry()
    return {"message": "学生已删除", "student_id": student_id}

# ---------- 实验管理 ----------

@app.post("/api/experiments", response_model=Experiment)
async def create_experiment(experiment: Experiment):
    """创建新实验"""
    experiment.id = str(uuid.uuid4())
    experiment.created_at = datetime.now()
    experiments_db[experiment.id] = experiment
    return experiment

@app.get("/api/experiments", response_model=List[Experiment])
async def list_experiments(
    difficulty: Optional[DifficultyLevel] = None,
    tag: Optional[str] = None,
    username: Optional[str] = None
):
    """获取实验列表（支持筛选）"""
    experiments = list (experiments_db.values())
    
    # 学生只能看到已发布的实验
    if username and not is_teacher(username):
        experiments = [e for e in experiments if e.published]
    
    if difficulty:
        experiments = [e for e in experiments if e.difficulty == difficulty]
    
    if tag:
        experiments = [e for e in experiments if tag in e.tags]
    
    return experiments

@app.get("/api/experiments/{experiment_id}", response_model=Experiment)
async def get_experiment(experiment_id: str):
    """获取实验详情"""
    if experiment_id not in experiments_db:
        raise HTTPException(status_code=404, detail="实验不存在")
    return experiments_db[experiment_id]

@app.put("/api/experiments/{experiment_id}", response_model=Experiment)
async def update_experiment(experiment_id: str, experiment: Experiment):
    """更新实验"""
    if experiment_id not in experiments_db:
        raise HTTPException(status_code=404, detail="实验不存在")
    
    experiment.id = experiment_id
    experiments_db[experiment_id] = experiment
    return experiment

@app.delete("/api/experiments/{experiment_id}")
async def delete_experiment(experiment_id: str):
    """删除实验"""
    if experiment_id not in experiments_db:
        raise HTTPException(status_code=404, detail="实验不存在")
    
    del experiments_db[experiment_id]
    return {"message": "实验已删除"}

# ---------- 学生实验管理 ----------

@app.post("/api/student-experiments/start/{experiment_id}")
async def start_experiment(experiment_id: str, student_id: str):
    """学生开始实验"""
    if experiment_id not in experiments_db:
        raise HTTPException(status_code=404, detail="实验不存在")
    
    # Create a personalized notebook file for the student
    experiment = experiments_db[experiment_id]
    user_notebook_name = f"{student_id}_{experiment_id[:8]}.ipynb"
    user_notebook_path = os.path.join("/home/jovyan/work", user_notebook_name)
    
    # Ensure work directory exists
    os.makedirs("/home/jovyan/work", exist_ok=True)
    
    # 1. Try to copy from course template
    template_path = ""
    if experiment.notebook_path:
        template_path = os.path.join("/home/jovyan", experiment.notebook_path)
    
    existing_records = [
        exp for exp in student_experiments_db.values()
        if exp.student_id == student_id and exp.experiment_id == experiment_id
    ]
    student_exp = max(
        existing_records,
        key=lambda item: item.start_time or datetime.min
    ) if existing_records else None

    if not os.path.exists(user_notebook_path):
        if template_path and os.path.exists(template_path):
            try:
                with open(template_path, 'r', encoding='utf-8') as src, open(user_notebook_path, 'w', encoding='utf-8') as dst:
                    dst.write(src.read())
                print(f"Copied template from {template_path} to {user_notebook_path}")
            except Exception as e:
                print(f"Error copying template: {e}")
                # Fallback to creating a new empty notebook
                _create_empty_notebook(user_notebook_path)
        else:
            # 2. If no template, create a new empty notebook
            print(f"Template not found at {template_path}, creating empty notebook")
            _create_empty_notebook(user_notebook_path)

    if student_exp is None:
        student_exp = StudentExperiment(
            id=str(uuid.uuid4()),
            experiment_id=experiment_id,
            student_id=student_id,
            status=ExperimentStatus.IN_PROGRESS,
            start_time=datetime.now(),
            notebook_content=user_notebook_name # Store the filename for later reference
        )
        student_experiments_db[student_exp.id] = student_exp
    
    return {
        "student_experiment_id": student_exp.id,
        "jupyter_url": f"http://localhost:8888/lab?token={JUPYTER_TOKEN}",
        "message": "实验环境已启动"
    }

def _create_empty_notebook(path):
    import json
    content = {
        "cells": [],
        "metadata": {},
        "nbformat": 4,
        "nbformat_minor": 5
    }
    try:
        with open(path, 'w', encoding='utf-8') as f:
            f.write(json.dumps(content))
    except Exception as e:
        print(f"Error creating empty notebook: {e}")

@app.post("/api/student-experiments/{student_exp_id}/submit")
async def submit_experiment(
    student_exp_id: str,
    submission: SubmitExperimentRequest
):
    """提交实验"""
    if student_exp_id not in student_experiments_db:
        raise HTTPException(status_code=404, detail="学生实验记录不存在")
    
    student_exp = student_experiments_db[student_exp_id]
    
    # Strategy: Find the most recently modified .ipynb file in the work directory
    # This handles cases where student edited a different file than assigned
    work_dir = "/home/jovyan/work"
    
    try:
        # Find all ipynb files in work directory
        ipynb_files = []
        if os.path.exists(work_dir):
            for filename in os.listdir(work_dir):
                if filename.endswith('.ipynb') and not filename.startswith('.'):
                    filepath = os.path.join(work_dir, filename)
                    mtime = os.path.getmtime(filepath)
                    ipynb_files.append((filepath, mtime, filename))
        
        if ipynb_files:
            # Sort by modification time, newest first
            ipynb_files.sort(key=lambda x: x[1], reverse=True)
            newest_file = ipynb_files[0][0]
            newest_filename = ipynb_files[2][2] if len(ipynb_files) > 2 else ipynb_files[0][2]
            
            print(f"Found {len(ipynb_files)} notebook files. Using newest: {newest_file}")
            
            with open(newest_file, 'r', encoding='utf-8') as f:
                student_exp.notebook_content = f.read()
            print(f"Read content from file: {newest_file} ({len(student_exp.notebook_content)} chars)")
        else:
            # Fallback to assigned filename
            notebook_filename = student_exp.notebook_content if (student_exp.notebook_content and student_exp.notebook_content.endswith('.ipynb')) else None
            if not notebook_filename:
                notebook_filename = f"{student_exp.student_id}_{student_exp.experiment_id[:8]}.ipynb"
            
            file_path = os.path.join(work_dir, notebook_filename)
            if os.path.exists(file_path):
                with open(file_path, 'r', encoding='utf-8') as f:
                    student_exp.notebook_content = f.read()
            else:
                student_exp.notebook_content = f"Error: No notebook files found in {work_dir}"
                
    except Exception as e:
        student_exp.notebook_content = f"Error reading notebooks: {str(e)}"
        print(f"Error reading notebooks: {e}")

    student_exp.status = ExperimentStatus.SUBMITTED
    student_exp.submit_time = datetime.now()
    
    return {
        "message": "实验已提交",
        "submit_time": student_exp.submit_time
    }


@app.post("/api/student-experiments/{student_exp_id}/pdf")
async def upload_submission_pdf(student_exp_id: str, file: UploadFile = File(...)):
    """学生上传提交PDF"""
    if student_exp_id not in student_experiments_db:
        raise HTTPException(status_code=404, detail="学生实验记录不存在")
    if not file.filename:
        raise HTTPException(status_code=400, detail="文件名不能为空")

    is_pdf = (
        file.filename.lower().endswith(".pdf")
        or (file.content_type or "").lower() == "application/pdf"
    )
    if not is_pdf:
        raise HTTPException(status_code=400, detail="仅支持 PDF 文件")

    student_exp = student_experiments_db[student_exp_id]
    submission_pdf_id = str(uuid.uuid4())
    safe_filename = file.filename.replace(" ", "_")
    file_path = os.path.join(UPLOAD_DIR, f"submission_{submission_pdf_id}_{safe_filename}")

    try:
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"保存PDF失败: {exc}") from exc

    file_size = os.path.getsize(file_path)
    if file_size <= 0:
        if os.path.exists(file_path):
            os.remove(file_path)
        raise HTTPException(status_code=400, detail="PDF文件为空")

    record = StudentSubmissionPDF(
        id=submission_pdf_id,
        student_exp_id=student_exp_id,
        experiment_id=student_exp.experiment_id,
        student_id=student_exp.student_id,
        filename=file.filename,
        file_path=file_path,
        content_type="application/pdf",
        size=file_size,
        created_at=datetime.now(),
    )
    submission_pdfs_db[submission_pdf_id] = record

    return {
        "id": record.id,
        "student_exp_id": record.student_exp_id,
        "filename": record.filename,
        "size": record.size,
        "created_at": record.created_at,
        "review_status": _pdf_status(record),
        "download_url": f"/api/student-submissions/{record.id}/download",
    }


@app.get("/api/student-experiments/{student_exp_id}/pdfs")
async def list_submission_pdfs(student_exp_id: str):
    """获取某次学生提交关联的PDF文件"""
    if student_exp_id not in student_experiments_db:
        raise HTTPException(status_code=404, detail="学生实验记录不存在")

    return [_pdf_to_payload(item) for item in _get_submission_pdfs(student_exp_id)]


@app.post("/api/student-submissions/{pdf_id}/view")
async def mark_submission_pdf_viewed(pdf_id: str, teacher_username: str):
    """教师标记PDF已查看"""
    _ensure_teacher(teacher_username)
    if pdf_id not in submission_pdfs_db:
        raise HTTPException(status_code=404, detail="提交PDF不存在")

    item = submission_pdfs_db[pdf_id]
    item.viewed = True
    item.viewed_at = datetime.now()
    item.viewed_by = teacher_username
    return _pdf_to_payload(item)


@app.post("/api/student-submissions/{pdf_id}/annotations")
async def add_submission_pdf_annotation(pdf_id: str, payload: PDFAnnotationCreateRequest):
    """教师对PDF添加批注"""
    _ensure_teacher(payload.teacher_username)
    if pdf_id not in submission_pdfs_db:
        raise HTTPException(status_code=404, detail="提交PDF不存在")

    content = _normalize_text(payload.content)
    if not content:
        raise HTTPException(status_code=400, detail="批注内容不能为空")

    item = submission_pdfs_db[pdf_id]
    if not item.viewed:
        item.viewed = True
        item.viewed_at = datetime.now()
        item.viewed_by = payload.teacher_username

    annotation = PDFAnnotation(
        id=str(uuid.uuid4()),
        teacher_username=payload.teacher_username,
        content=content,
        created_at=datetime.now(),
    )
    item.annotations.append(annotation)
    return _pdf_to_payload(item)

@app.get("/api/student-experiments/my-experiments/{student_id}")
async def get_student_experiments(student_id: str):
    """获取学生的所有实验"""
    student_exps = [
        exp for exp in student_experiments_db.values()
        if exp.student_id == student_id
    ]
    return student_exps

@app.get("/api/student-experiments/{student_exp_id}")
async def get_student_experiment_detail(student_exp_id: str):
    """获取学生实验详情"""
    if student_exp_id not in student_experiments_db:
        raise HTTPException(status_code=404, detail="学生实验记录不存在")
    return student_experiments_db[student_exp_id]

@app.get("/api/student/courses-with-status")
async def get_student_courses_with_status(student_id: str):
    """获取学生的课程列表及完成状态"""
    # 获取所有已发布的课程
    published_courses = [
        exp for exp in experiments_db.values()
        if exp.published
    ]
    
    # 获取该学生的所有实验记录
    student_records = {
        exp.experiment_id: exp
        for exp in student_experiments_db.values()
        if exp.student_id == student_id
    }
    
    # 组合数据
    courses_with_status = []
    for course in published_courses:
        record = student_records.get(course.id)
        courses_with_status.append({
            "course": course,
            "status": record.status.value if record else "未开始",
            "start_time": record.start_time if record else None,
            "submit_time": record.submit_time if record else None,
            "score": record.score if record else None,
            "student_exp_id": record.id if record else None
        })
    
    return courses_with_status


@app.get("/api/student/profile")
async def get_student_profile(student_id: str):
    """Get student profile for student-side header display."""
    student = students_db.get(student_id)
    if not student:
        raise HTTPException(status_code=404, detail="学生不存在")
    return {
        "student_id": student.student_id,
        "real_name": student.real_name,
        "class_name": student.class_name,
        "organization": student.organization,
    }

# ---------- 教师功能 ----------

@app.get("/api/teacher/experiments/{experiment_id}/submissions")
async def get_experiment_submissions(experiment_id: str):
    """教师查看某个实验的所有提交"""
    submissions = []
    for exp in student_experiments_db.values():
        if exp.experiment_id != experiment_id:
            continue
        payload = exp.dict()
        pdf_items = _get_submission_pdfs(exp.id)
        payload["pdf_attachments"] = [
            _pdf_to_payload(item)
            for item in pdf_items
        ]
        payload["pdf_count"] = len(pdf_items)
        submissions.append(payload)

    return submissions

@app.post("/api/teacher/grade/{student_exp_id}")
async def grade_experiment(
    student_exp_id: str,
    score: float,
    comment: Optional[str] = None,
    teacher_username: Optional[str] = None
):
    """教师评分"""
    if student_exp_id not in student_experiments_db:
        raise HTTPException(status_code=404, detail="学生实验记录不存在")
    
    if not (0 <= score <= 100):
        raise HTTPException(status_code=400, detail="分数必须在0-100之间")
    
    student_exp = student_experiments_db[student_exp_id]
    student_exp.score = score
    student_exp.teacher_comment = comment
    student_exp.status = ExperimentStatus.GRADED

    reviewer = teacher_username if teacher_username and is_teacher(teacher_username) else "teacher"
    now = datetime.now()
    for item in submission_pdfs_db.values():
        if item.student_exp_id != student_exp_id:
            continue
        item.reviewed = True
        item.reviewed_at = now
        item.reviewed_by = reviewer
        if not item.viewed:
            item.viewed = True
            item.viewed_at = now
            item.viewed_by = reviewer
    
    return {
        "message": "评分成功",
        "score": score
    }

# ---------- 教师课程管理 ----------

@app.get("/api/teacher/courses")
async def get_teacher_courses(teacher_username: str):
    """获取教师创建的所有课程"""
    if not is_teacher(teacher_username):
        raise HTTPException(status_code=403, detail="权限不足")
    
    courses = [
        exp for exp in experiments_db.values()
        if exp.created_by == teacher_username
    ]
    return courses

@app.patch("/api/teacher/courses/{course_id}/publish")
async def toggle_course_publish(course_id: str, teacher_username: str, published: bool):
    """发布/取消发布课程"""
    if not is_teacher(teacher_username):
        raise HTTPException(status_code=403, detail="权限不足")
    
    if course_id not in experiments_db:
        raise HTTPException(status_code=404, detail="课程不存在")
    
    course = experiments_db[course_id]
    if course.created_by != teacher_username:
        raise HTTPException(status_code=403, detail="只能管理自己创建的课程")
    
    course.published = published
    return {
        "message": f"课程已{'发布' if published else '取消发布'}",
        "published": published
    }

@app.get("/api/teacher/progress")
async def get_all_student_progress(teacher_username: str):
    """查看所有学生进度"""
    if not is_teacher(teacher_username):
        raise HTTPException(status_code=403, detail="权限不足")
    
    # 获取该教师所有课程的学生实验记录
    teacher_courses = [
        exp.id for exp in experiments_db.values()
        if exp.created_by == teacher_username
    ]
    
    progress = [
        {
            "student_id": exp.student_id,
            "experiment_id": exp.experiment_id,
            "status": exp.status.value,
            "start_time": exp.start_time,
            "submit_time": exp.submit_time,
            "score": exp.score
        }
        for exp in student_experiments_db.values()
        if exp.experiment_id in teacher_courses
    ]
    
    return progress

@app.get("/api/teacher/statistics")
async def get_statistics():
    """获取统计数据"""
    total_experiments = len(experiments_db)
    total_submissions = len(student_experiments_db)
    
    status_count = {}
    for exp in student_experiments_db.values():
        status_count[exp.status.value] = status_count.get(exp.status.value, 0) + 1
    
    return {
        "total_experiments": total_experiments,
        "total_submissions": total_submissions,
        "status_distribution": status_count
    }

# ==================== 附件管理 ====================

class Attachment(BaseModel):
    id: str
    experiment_id: str
    filename: str
    file_path: str
    content_type: str
    size: int
    created_at: datetime

attachments_db = {}

@app.post("/api/teacher/experiments/{experiment_id}/attachments")
async def upload_attachments(
    experiment_id: str,
    files: List[UploadFile] = File(...)
):
    """上传附件"""
    if experiment_id not in experiments_db:
        raise HTTPException(status_code=404, detail="实验不存在")
    
    uploaded_files = []
    
    for file in files:
        # Generate unique ID and filename
        att_id = str(uuid.uuid4())
        # Prevent filename collision
        safe_filename = file.filename.replace(" ", "_")
        file_path = os.path.join(UPLOAD_DIR, f"{att_id}_{safe_filename}")
        
        # Save to disk
        try:
            with open(file_path, "wb") as buffer:
                shutil.copyfileobj(file.file, buffer)
        except Exception as e:
            print(f"Error saving file {file.filename}: {e}")
            continue
            
        # Create metadata
        attachment = Attachment(
            id=att_id,
            experiment_id=experiment_id,
            filename=file.filename,
            file_path=file_path,
            content_type=file.content_type or "application/octet-stream",
            size=os.path.getsize(file_path),
            created_at=datetime.now()
        )
        
        attachments_db[att_id] = attachment
        uploaded_files.append(attachment)
    
    return uploaded_files

@app.get("/api/experiments/{experiment_id}/attachments", response_model=List[Attachment])
async def list_attachments(experiment_id: str):
    """获取实验附件列表"""
    return [
        att for att in attachments_db.values()
        if att.experiment_id == experiment_id
    ]

@app.get("/api/attachments/{attachment_id}/download")
async def download_attachment(attachment_id: str):
    """下载附件"""
    if attachment_id not in attachments_db:
        raise HTTPException(status_code=404, detail="附件不存在")
    
    att = attachments_db[attachment_id]
    if not os.path.exists(att.file_path):
        raise HTTPException(status_code=404, detail="文件物理路径不存在")
        
    lower_filename = att.filename.lower()
    is_pdf = att.content_type == "application/pdf" or lower_filename.endswith(".pdf")
    is_ppt = (
        att.content_type in [
            "application/vnd.ms-powerpoint",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ]
        or lower_filename.endswith(".ppt")
        or lower_filename.endswith(".pptx")
    )
    content_disposition = "inline" if (is_pdf or is_ppt) else "attachment"
    
    # Ensure Content-Type is correct for common preview file types
    if is_pdf:
        media_type = "application/pdf"
    elif lower_filename.endswith(".pptx"):
        media_type = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    elif lower_filename.endswith(".ppt"):
        media_type = "application/vnd.ms-powerpoint"
    else:
        media_type = att.content_type
    
    # Use ASCII filename for inline display to prevent header encoding issues in some browsers
    response_filename = "document.pdf" if is_pdf else att.filename
    
    return FileResponse(
        path=att.file_path,
        filename=response_filename,
        media_type=media_type,
        content_disposition_type=content_disposition
    )


# ==================== 资源文件管理 ====================

@app.post("/api/admin/resources/upload")
async def upload_resource_file(
    teacher_username: str,
    file: UploadFile = File(...)
):
    """管理员上传资源文件"""
    _ensure_teacher(teacher_username)

    if not file.filename:
        raise HTTPException(status_code=400, detail="文件名不能为空")

    original_filename = os.path.basename(file.filename)
    extension = os.path.splitext(original_filename)[1].lower()
    if extension not in ALLOWED_RESOURCE_EXTENSIONS:
        raise HTTPException(status_code=400, detail="暂不支持该文件类型")

    safe_filename = original_filename.replace(" ", "_").replace("/", "_").replace("\\", "_")
    resource_id = str(uuid.uuid4())
    file_path = os.path.join(UPLOAD_DIR, f"resource_{resource_id}_{safe_filename}")

    try:
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"文件保存失败: {exc}") from exc

    file_size = os.path.getsize(file_path)
    if file_size <= 0:
        if os.path.exists(file_path):
            os.remove(file_path)
        raise HTTPException(status_code=400, detail="上传文件为空")

    inferred_content_type = file.content_type or mimetypes.guess_type(original_filename)[0] or "application/octet-stream"
    record = ResourceFile(
        id=resource_id,
        filename=original_filename,
        file_path=file_path,
        file_type=extension.lstrip("."),
        content_type=inferred_content_type,
        size=file_size,
        created_at=datetime.now(),
        created_by=teacher_username,
    )
    resource_files_db[record.id] = record
    _save_resource_registry()
    return _resource_to_payload(record)


@app.get("/api/admin/resources")
async def list_resource_files(
    teacher_username: str,
    name: Optional[str] = None,
    file_type: Optional[str] = None
):
    """管理员查看资源文件列表"""
    _ensure_teacher(teacher_username)
    items = _list_resource_records(name_filter=name or "", type_filter=file_type or "")
    payload_items = [_resource_to_payload(item) for item in items]
    return {"total": len(payload_items), "items": payload_items}


@app.get("/api/admin/resources/{resource_id}")
async def get_resource_file_detail(resource_id: str, teacher_username: str):
    """管理员查看资源文件详情"""
    _ensure_teacher(teacher_username)
    record = _get_resource_or_404(resource_id)
    _ensure_resource_file_exists(record)

    payload = _resource_to_payload(record)
    preview_mode = payload["preview_mode"]
    if preview_mode in {"markdown", "text"}:
        payload["preview_text"] = _read_text_preview(record.file_path)
    elif preview_mode == "docx":
        payload["preview_text"] = _read_docx_preview(record.file_path)
    else:
        payload["preview_text"] = ""
    return payload


@app.delete("/api/admin/resources/{resource_id}")
async def delete_resource_file(resource_id: str, teacher_username: str):
    """管理员删除资源文件"""
    _ensure_teacher(teacher_username)
    record = _get_resource_or_404(resource_id)

    if os.path.exists(record.file_path):
        try:
            os.remove(record.file_path)
        except OSError as exc:
            raise HTTPException(status_code=500, detail=f"删除文件失败: {exc}") from exc

    resource_files_db.pop(resource_id, None)
    _save_resource_registry()
    return {"message": "资源文件已删除", "id": resource_id}


@app.get("/api/admin/resources/{resource_id}/preview")
async def preview_resource_file(resource_id: str, teacher_username: str):
    """在线预览资源文件"""
    _ensure_teacher(teacher_username)
    record = _get_resource_or_404(resource_id)
    _ensure_resource_file_exists(record)

    preview_mode = _resource_preview_mode(record)
    if preview_mode != "pdf":
        raise HTTPException(status_code=400, detail="该文件类型不支持二进制在线预览")

    return FileResponse(
        path=record.file_path,
        filename="document.pdf",
        media_type="application/pdf",
        content_disposition_type="inline",
    )


@app.get("/api/admin/resources/{resource_id}/download")
async def download_resource_file(resource_id: str, teacher_username: str):
    """下载资源文件"""
    _ensure_teacher(teacher_username)
    record = _get_resource_or_404(resource_id)
    _ensure_resource_file_exists(record)

    media_type = record.content_type or mimetypes.guess_type(record.filename)[0] or "application/octet-stream"
    return FileResponse(
        path=record.file_path,
        filename=record.filename,
        media_type=media_type,
        content_disposition_type="attachment",
    )


@app.get("/api/student/resources")
async def list_student_resource_files(
    student_id: str,
    name: Optional[str] = None,
    file_type: Optional[str] = None
):
    """学生查看资源文件列表"""
    _ensure_student(student_id)
    items = _list_resource_records(name_filter=name or "", type_filter=file_type or "")
    payload_items = [_resource_to_payload(item, route_prefix="/api/student/resources") for item in items]
    return {"total": len(payload_items), "items": payload_items}


@app.get("/api/student/resources/{resource_id}")
async def get_student_resource_file_detail(resource_id: str, student_id: str):
    """学生查看资源文件详情"""
    _ensure_student(student_id)
    record = _get_resource_or_404(resource_id)
    _ensure_resource_file_exists(record)

    payload = _resource_to_payload(record, route_prefix="/api/student/resources")
    preview_mode = payload["preview_mode"]
    if preview_mode in {"markdown", "text"}:
        payload["preview_text"] = _read_text_preview(record.file_path)
    elif preview_mode == "docx":
        payload["preview_text"] = _read_docx_preview(record.file_path)
    else:
        payload["preview_text"] = ""
    return payload


@app.get("/api/student/resources/{resource_id}/preview")
async def preview_student_resource_file(resource_id: str, student_id: str):
    """学生在线预览资源文件"""
    _ensure_student(student_id)
    record = _get_resource_or_404(resource_id)
    _ensure_resource_file_exists(record)

    preview_mode = _resource_preview_mode(record)
    if preview_mode != "pdf":
        raise HTTPException(status_code=400, detail="该文件类型不支持二进制在线预览")

    return FileResponse(
        path=record.file_path,
        filename="document.pdf",
        media_type="application/pdf",
        content_disposition_type="inline",
    )


@app.get("/api/student/resources/{resource_id}/download")
async def download_student_resource_file(resource_id: str, student_id: str):
    """学生下载资源文件"""
    _ensure_student(student_id)
    record = _get_resource_or_404(resource_id)
    _ensure_resource_file_exists(record)

    media_type = record.content_type or mimetypes.guess_type(record.filename)[0] or "application/octet-stream"
    return FileResponse(
        path=record.file_path,
        filename=record.filename,
        media_type=media_type,
        content_disposition_type="attachment",
    )


@app.get("/api/student-submissions/{pdf_id}/download")
async def download_submission_pdf(pdf_id: str, teacher_username: Optional[str] = None):
    """下载学生提交的PDF文件"""
    if pdf_id not in submission_pdfs_db:
        raise HTTPException(status_code=404, detail="提交PDF不存在")

    record = submission_pdfs_db[pdf_id]
    if not os.path.exists(record.file_path):
        raise HTTPException(status_code=404, detail="PDF文件不存在")

    if teacher_username and is_teacher(teacher_username):
        record.viewed = True
        record.viewed_at = datetime.now()
        record.viewed_by = teacher_username

    return FileResponse(
        path=record.file_path,
        filename=record.filename,
        media_type="application/pdf",
        content_disposition_type="inline",
    )

# ==================== AI集成接口 ====================

@app.post("/api/ai/code-review")
async def ai_code_review(code: str, language: str = "python"):
    """AI代码审查"""
    # 这里集成AI模型进行代码审查
    # 示例返回
    return {
        "issues": [
            {"line": 5, "type": "warning", "message": "变量名不规范"},
            {"line": 12, "type": "error", "message": "缺少异常处理"}
        ],
        "suggestions": [
            "建议添加类型注解",
            "考虑使用列表推导式优化性能"
        ],
        "overall_score": 85
    }

@app.post("/api/ai/explain-code")
async def ai_explain_code(code: str):
    """AI代码解释"""
    return {
        "explanation": "这段代码实现了...",
        "key_concepts": ["循环", "条件判断", "列表操作"],
        "complexity": "O(n)"
    }

@app.post("/api/ai/debug-help")
async def ai_debug_help(code: str, error_message: str):
    """AI调试帮助"""
    return {
        "possible_causes": [
            "数组越界",
            "类型不匹配"
        ],
        "suggestions": [
            "检查循环索引范围",
            "使用try-except捕获异常"
        ],
        "fixed_code": "# 修复后的代码..."
    }

@app.post("/api/ai/chat")
async def ai_chat(question: str, context: Optional[str] = None):
    """AI问答助手"""
    return {
        "answer": "根据你的问题...",
        "related_topics": ["Python基础", "数据结构"],
        "references": ["官方文档链接"]
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

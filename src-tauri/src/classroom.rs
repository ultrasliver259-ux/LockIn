//! Offline projection for complete, student-scoped Classroom results.
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Work {
    id: String,
    title: String,
    state: String,
    max_points: Option<f64>,
    due_date: Option<Date>,
    due_time: Option<Time>,
    grade_category: Option<Category>,
}

#[derive(Deserialize, serde::Serialize)]
struct Date {
    year: u32,
    month: u32,
    day: u32,
}

#[derive(Deserialize, serde::Serialize)]
struct Time {
    #[serde(default)]
    hours: u32,
    #[serde(default)]
    minutes: u32,
}

#[derive(Deserialize, serde::Serialize)]
struct Category {
    name: String,
    weight: Option<u32>,
}

#[derive(Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Gradebook {
    calculation_type: String,
    grade_categories: Option<Vec<Category>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Course {
    id: String,
    name: String,
    section: Option<String>,
    gradebook_settings: Option<Gradebook>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Submission {
    course_work_id: String,
    course_id: String,
    user_id: String,
    state: String,
    assigned_grade: Option<f64>,
}

/// Call only after fetching every page for one authorized student and course.
/// Returns only fields consumed by the existing offline parser.
pub fn project_course(
    course: Value,
    work: Vec<Value>,
    submissions: Vec<Value>,
    student_id: &str,
) -> Result<Value, &'static str> {
    const INVALID: &str = "CLASSROOM_INVALID_SNAPSHOT";
    let course: Course = serde_json::from_value(course).map_err(|_| INVALID)?;
    if student_id.is_empty() || course.id.is_empty() {
        return Err(INVALID);
    }
    let mut work_ids = HashSet::new();
    let mut published = HashSet::new();
    let mut items = Vec::with_capacity(work.len());
    for item in work {
        let item: Work = serde_json::from_value(item).map_err(|_| INVALID)?;
        if item.id.is_empty() || !work_ids.insert(item.id.clone()) {
            return Err(INVALID);
        }
        if item.state != "PUBLISHED" {
            continue;
        }
        published.insert(item.id.clone());
        items.push(json!({
            "id": item.id, "title": item.title, "state": item.state,
            "maxPoints": item.max_points, "dueDate": item.due_date,
            "dueTime": item.due_time, "gradeCategory": item.grade_category
        }));
    }

    let mut joined = HashSet::new();
    let mut grades = Vec::with_capacity(submissions.len());
    for result in submissions {
        let result: Submission = serde_json::from_value(result).map_err(|_| INVALID)?;
        if result.user_id != student_id
            || result.course_id != course.id
            || !published.contains(&result.course_work_id)
            || !joined.insert(result.course_work_id.clone())
        {
            return Err(INVALID);
        }
        grades.push(json!({
            "courseWorkId": result.course_work_id,
            "state": result.state,
            "assignedGrade": result.assigned_grade
        }));
    }
    // An omitted submission can otherwise be mistaken for missing work.
    if joined != published {
        return Err(INVALID);
    }
    Ok(json!({
        "kind": "lockin.gclassroom-api.v1",
        "course": {
            "id": course.id, "name": course.name, "section": course.section,
            "gradebookSettings": course.gradebook_settings
        },
        "courseWork": items,
        "studentSubmissions": grades
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_only_student_scoped_complete_snapshots() {
        let course = json!({"id":"c","name":"Synthetic","ownerId":"private"});
        let work = json!({"id":"w","state":"PUBLISHED","title":"Quiz","maxPoints":10,"description":"private"});
        let submission = json!({"courseId":"c","courseWorkId":"w","state":"RETURNED","assignedGrade":8,"userId":"student"});
        let result = project_course(
            course.clone(),
            vec![work.clone()],
            vec![submission.clone()],
            "student",
        )
        .unwrap();
        let text = result.to_string();
        assert!(
            !text.contains("private") && !text.contains("userId") && !text.contains("\"student\"")
        );
        assert_eq!(
            result["studentSubmissions"][0]["assignedGrade"].as_f64(),
            Some(8.0)
        );

        for invalid in [
            vec![],
            vec![submission.clone(), submission.clone()],
            vec![json!({"courseId":"c","courseWorkId":"w","state":"RETURNED","userId":"other"})],
            vec![
                json!({"courseId":"other","courseWorkId":"w","state":"RETURNED","userId":"student"}),
            ],
        ] {
            assert!(
                project_course(course.clone(), vec![work.clone()], invalid, "student").is_err()
            );
        }
    }
}

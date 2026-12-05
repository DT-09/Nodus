#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Severity { Critical, High, Medium, Low }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Autonomy { Recommend, ApprovalRequired, Bounded }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Decision { Blocked, ApprovalRequired, PermittedInternal }

#[derive(Clone, Debug, PartialEq)]
pub struct Signal {
    pub severity: Severity,
    pub confidence: f64,
    pub objective_match: bool,
    pub has_evidence: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Policy {
    pub autonomy: Autonomy,
    pub paused: bool,
    pub action_allowed: bool,
    pub action_blocked: bool,
    pub action_is_internal_review: bool,
}

pub fn priority_score(signal: &Signal) -> f64 {
    let severity = match signal.severity {
        Severity::Critical => 1.0,
        Severity::High => 0.82,
        Severity::Medium => 0.58,
        Severity::Low => 0.30,
    };
    let confidence = if signal.confidence.is_finite() {
        signal.confidence.clamp(0.0, 1.0)
    } else { 0.0 };
    let objective = if signal.objective_match { 1.0 } else { 0.78 };
    let evidence = if signal.has_evidence { 1.0 } else { 0.5 };
    (severity * confidence * objective * evidence * 1000.0).round() / 1000.0
}

pub fn decide(policy: &Policy) -> Decision {
    if policy.paused || policy.action_blocked {
        return Decision::Blocked;
    }
    if policy.autonomy == Autonomy::Bounded
        && policy.action_allowed
        && policy.action_is_internal_review {
        return Decision::PermittedInternal;
    }
    Decision::ApprovalRequired
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn confidence_is_clamped_and_non_finite_is_zero() {
        let mut signal = Signal { severity: Severity::High, confidence: 4.0, objective_match: true, has_evidence: true };
        assert_eq!(priority_score(&signal), 0.82);
        signal.confidence = f64::NAN;
        assert_eq!(priority_score(&signal), 0.0);
    }

    #[test]
    fn pause_always_blocks() {
        let policy = Policy { autonomy: Autonomy::Bounded, paused: true, action_allowed: true, action_blocked: false, action_is_internal_review: true };
        assert_eq!(decide(&policy), Decision::Blocked);
    }

    #[test]
    fn bounded_mode_only_permits_allowlisted_internal_reviews() {
        let policy = Policy { autonomy: Autonomy::Bounded, paused: false, action_allowed: true, action_blocked: false, action_is_internal_review: true };
        assert_eq!(decide(&policy), Decision::PermittedInternal);
        let external = Policy { action_is_internal_review: false, ..policy };
        assert_eq!(decide(&external), Decision::ApprovalRequired);
    }

    #[test]
    fn explicit_block_overrides_allowlist() {
        let policy = Policy { autonomy: Autonomy::Bounded, paused: false, action_allowed: true, action_blocked: true, action_is_internal_review: true };
        assert_eq!(decide(&policy), Decision::Blocked);
    }
}

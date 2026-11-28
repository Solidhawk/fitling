import Foundation
import Observation
import SwiftData
import FitlingCore

@Observable
@MainActor
final class ProfileViewModel {
    enum SaveResult: Equatable {
        case saved
        /// The targets were set by hand; the user decides whether the new profile replaces them.
        case askRecalculate
    }

    enum TargetsError: Error, Equatable {
        case outOfRange(field: String)
    }

    let profile: UserProfile
    private let sync: SyncEngine
    private let timeZone: TimeZone
    private let now: () -> Date
    private var syncTask: Task<Void, Never>?

    init(profile: UserProfile, sync: SyncEngine, timeZone: TimeZone = .current, now: @escaping () -> Date = Date.init) {
        self.profile = profile
        self.sync = sync
        self.timeZone = timeZone
        self.now = now
    }

    /// Today where the user is.
    var today: Day {
        Day(now(), timeZone: timeZone)
    }

    /// Nil only when a newer app version stored a value this version does not know.
    var plan: EnergyPlan? {
        profile.bodyProfile.map { NutritionEngine.plan(for: $0, on: today) }
    }

    var syncProblemKey: String? {
        sync.problemKey
    }

    /// Warnings for the target as it is now, also one the user typed in. They never block (D-10).
    var warnings: [TargetWarning] {
        guard let plan, let body = profile.bodyProfile else { return [] }
        let found = NutritionEngine.warnings(forKcal: profile.kcalTarget, bmr: plan.bmr, tdee: plan.tdee, sex: body.sex)
        return TargetWarning.allCases.filter(found.contains)
    }

    func saveProfile(_ body: BodyProfile) -> SaveResult {
        profile.update(body: body)
        if !profile.targetsAreManual, let plan, plan.targets != profile.targets {
            setTargets(plan.targets)
        }
        markChanged()
        return profile.targetsAreManual ? .askRecalculate : .saved
    }

    /// The targets a new weight leads to, to ask about first (UNFORGET A8): only when they follow the plan and move
    /// noticeably (NutritionEngine.asksAfterWeighing). Targets set by hand are the user's, and a weight the profile
    /// cannot hold changes nothing.
    func targetsAfterWeighing(_ weightKg: Double) -> NutritionTargets? {
        guard !profile.targetsAreManual, Limits.weightKg.contains(weightKg), var body = profile.bodyProfile else { return nil }
        body.weightKg = weightKg
        let targets = NutritionEngine.plan(for: body, on: today).targets
        return NutritionEngine.asksAfterWeighing(from: profile.targets, to: targets) ? targets : nil
    }

    /// The new weight into the profile: targets that follow the plan move with it, targets set by hand stay.
    func takeWeight(_ weightKg: Double) {
        // The same weight again changes nothing, so nothing is sent.
        guard Limits.weightKg.contains(weightKg), var body = profile.bodyProfile, body.weightKg != weightKg else { return }
        body.weightKg = weightKg
        _ = saveProfile(body)
    }

    func recalculateTargets() {
        guard let plan else { return }
        setTargets(plan.targets)
        profile.targetsAreManual = false
        markChanged()
    }

    func saveTargets(_ targets: NutritionTargets) throws(TargetsError) {
        guard Limits.kcal.contains(targets.kcal) else { throw .outOfRange(field: "kcal") }
        guard Limits.proteinG.contains(targets.proteinG) else { throw .outOfRange(field: "protein") }
        guard Limits.carbsG.contains(targets.carbsG) else { throw .outOfRange(field: "carbs") }
        guard Limits.fatG.contains(targets.fatG) else { throw .outOfRange(field: "fat") }
        setTargets(targets)
        profile.targetsAreManual = true
        markChanged()
    }

    /// New targets hold from today on; earlier days keep the targets they had.
    private func setTargets(_ targets: NutritionTargets) {
        profile.update(targets: targets)
        sync.context.recordTargets(targets, for: profile.id, from: today, at: now())
    }

    /// Saved right away, so a change survives the app being closed; sent a moment later.
    private func markChanged() {
        profile.updatedAt = now()
        profile.needsPush = true
        try? sync.context.save()
        scheduleSync()
    }

    /// Waits two seconds so a burst of edits becomes one round (ARCHITECTURE §3.5).
    private func scheduleSync() {
        syncTask?.cancel()
        syncTask = Task { [sync] in
            try? await Task.sleep(for: .seconds(2))
            guard !Task.isCancelled else { return }
            await sync.sync()
        }
    }
}

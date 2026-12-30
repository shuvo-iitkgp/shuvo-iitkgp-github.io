#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

/// Independent SQL reference over flattened integer rows.
/// Orders hold [sku, quantity]; products hold [sku, region, price in cents].
/// Return sorted [region, sum] pairs, preserving zero-valued groups.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub fn reference_query(orders: &[i32], products: &[i32], regions: u32) -> Vec<f64> {
    let mut totals = vec![None::<i64>; regions as usize];
    for order in orders.chunks_exact(2) {
        for product in products.chunks_exact(3) {
            if order[0] == product[0] {
                let value = i64::from(order[1]) * i64::from(product[2]);
                let entry = &mut totals[product[1] as usize];
                *entry = Some(entry.unwrap_or(0) + value);
            }
        }
    }
    totals
        .into_iter()
        .enumerate()
        .flat_map(|(region, total)| total.map(|value| [region as f64, value as f64]))
        .flatten()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::reference_query;

    #[test]
    fn duplicate_matches_and_zero_groups_are_retained() {
        assert_eq!(
            reference_query(&[7, 3, 8, 0], &[7, 1, 250, 7, 1, 400, 7, 2, 100, 8, 0, 2], 4),
            vec![0.0, 0.0, 1.0, 1950.0, 2.0, 300.0],
        );
    }

    #[test]
    fn accumulation_does_not_wrap_to_32_bits() {
        assert_eq!(reference_query(&[1, 60000], &[1, 2, 60000], 4), vec![2.0, 3600000000.0]);
        assert!(reference_query(&[2, 3], &[], 4).is_empty());
    }
}
